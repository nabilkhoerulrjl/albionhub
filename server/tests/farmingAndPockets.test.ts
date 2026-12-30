import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AlbionDatabase } from '../src/db/database.js';

describe('Virtual Pockets & Island Farming Ledger', () => {
  it('seeds 3 default business pockets, supports custom Repair pocket CRUD, and blocks deleting system pockets', () => {
    const testDb = new AlbionDatabase(':memory:');
    const user = testDb.createLocalUser({
      email: 'farmer@albionhub.test',
      displayName: 'BridgewatchFarmer',
      passwordHash: 'hash',
    });

    const defaults = testDb.ensureDefaultPockets(user.id, 'east');
    assert.equal(defaults.length, 3);
    assert.deepEqual(
      defaults.map((p) => p.slugRole),
      ['working_capital', 'business_cash', 'profit_vault']
    );

    // System pocket cannot be deleted
    assert.equal(testDb.deletePocket(user.id, defaults[0].id), false);

    // Custom pocket creation, transaction, transfer, and deletion
    const repair = testDb.createPocket({
      userId: user.id,
      server: 'east',
      name: 'Dana Repair & Gear',
      icon: 'bi-shield-check',
      color: '#dc2626',
      initialBalance: 250_000,
      targetAmount: 1_000_000,
    });
    assert.equal(repair.balance, 250_000);
    assert.equal(repair.isSystem, false);

    // Spend 50,000 for gear repair
    const afterSpend = testDb.transactPocket({
      userId: user.id,
      server: 'east',
      pocketId: repair.id,
      txType: 'expense',
      amount: 50_000,
      note: 'Repair after Mists',
    });
    assert.equal(afterSpend.balance, 200_000);

    // Reject overdraft
    assert.throws(() =>
      testDb.transactPocket({
        userId: user.id,
        server: 'east',
        pocketId: repair.id,
        txType: 'expense',
        amount: 999_999,
      })
    );

    // Atomic transfer 50,000 from Repair to Modal Berputar
    const moved = testDb.transferBetweenPockets({
      userId: user.id,
      server: 'east',
      fromPocketId: repair.id,
      toPocketId: defaults[0].id,
      amount: 50_000,
      note: 'Top up seed capital',
    });
    assert.equal(moved.from.balance, 150_000);
    assert.equal(moved.to.balance, 50_000);

    assert.equal(testDb.deletePocket(user.id, repair.id), true);
    testDb.close();
  });

  it('escrows seed capital on plant, auto-returns 100% principal on settle, splits net cash profit accurately, and tracks kept crafting stock', () => {
    const testDb = new AlbionDatabase(':memory:');
    const user = testDb.createLocalUser({
      email: 'teasel@albionhub.test',
      displayName: 'TeaselKing',
      passwordHash: 'hash',
    });

    const pockets = testDb.ensureDefaultPockets(user.id, 'east');
    const modalPocket = pockets.find((p) => p.slugRole === 'working_capital')!;
    const kasPocket = pockets.find((p) => p.slugRole === 'business_cash')!;
    const labaPocket = pockets.find((p) => p.slugRole === 'profit_vault')!;

    // Fund Modal Berputar with 500,000 Silver
    testDb.transactPocket({
      userId: user.id,
      server: 'east',
      pocketId: modalPocket.id,
      txType: 'allocate',
      amount: 500_000,
      note: 'Initial farm capital',
    });

    // Configure 70% Profit Vault / 30% Business Cash split
    testDb.saveFarmingSettings(user.id, 'east', {
      islandCity: 'Bridgewatch',
      maxPlots: 16,
      isPremium: true,
      capitalPocketId: modalPocket.id,
      profitSplits: [
        { pocketId: labaPocket.id, percent: 70 },
        { pocketId: kasPocket.id, percent: 30 },
      ],
      discordHarvestPing: true,
    });

    // Plant 8 plots of T5 Dragon Teasel costing 400,000 Silver
    const plantedAt = 1_700_000_000;
    const cycle = testDb.createFarmingCycle({
      userId: user.id,
      server: 'east',
      city: 'Bridgewatch',
      cropId: 'T5_TEASEL',
      cropName: 'Dragon Teasel',
      plotCount: 8,
      seedsBought: 40,
      seedCostSilver: 400_000,
      useFocus: false,
      isPremium: true,
      deductFromPocketId: modalPocket.id,
      plantedAt,
    });

    // 1. Verify escrow & 22h harvest timer
    assert.equal(cycle.harvestReadyAt, plantedAt + 22 * 3600);
    assert.equal(testDb.getPocketById(user.id, modalPocket.id)!.balance, 100_000);
    const midStats = testDb.getFarmingEscrowAndStockStats(user.id, 'east');
    assert.equal(midStats.activeCropEscrowSilver, 400_000);
    assert.equal(midStats.activePlotsCount, 8);

    // 2. Verify 22h due harvest notification query
    assert.equal(testDb.listDueHarvestNotifyCycles(plantedAt + 21 * 3600).length, 0);
    const due = testDb.listDueHarvestNotifyCycles(plantedAt + 22 * 3600);
    assert.equal(due.length, 1);
    testDb.markHarvestNotified(cycle.id);
    assert.equal(testDb.listDueHarvestNotifyCycles(plantedAt + 23 * 3600).length, 0);

    // 3. Settle mixed harvest: sold 550,000 Silver raw + kept 200 herbs (~100,000 Silver) for potions
    const settled = testDb.settleFarmingCycle({
      userId: user.id,
      id: cycle.id,
      cropName: 'Dragon Teasel',
      harvestQty: 712,
      seedReturned: 58,
      soldQty: 512,
      soldRevenueSilver: 550_000,
      keptQty: 200,
      keptEstValueSilver: 100_000,
      applyPocketSettlement: true,
    });

    assert.equal(settled.principalReturnedSilver, 400_000);
    assert.equal(settled.netCashProfitSilver, 150_000);

    // Modal Berputar restored back to full 500,000!
    assert.equal(testDb.getPocketById(user.id, modalPocket.id)!.balance, 500_000);
    // 150,000 net profit split 70% (105,000) and 30% (45,000)
    assert.equal(testDb.getPocketById(user.id, labaPocket.id)!.balance, 105_000);
    assert.equal(testDb.getPocketById(user.id, kasPocket.id)!.balance, 45_000);

    const endStats = testDb.getFarmingEscrowAndStockStats(user.id, 'east');
    assert.equal(endStats.activeCropEscrowSilver, 0);
    assert.equal(endStats.totalCashProfitSilver, 150_000);
    assert.equal(endStats.keptStockValueSilver, 100_000);

    testDb.close();
  });

  it('refunds escrowed seed capital if an active growing cycle is canceled', () => {
    const testDb = new AlbionDatabase(':memory:');
    const user = testDb.createLocalUser({
      email: 'cancel@albionhub.test',
      displayName: 'CancelFarmer',
      passwordHash: 'hash',
    });

    const modalPocket = testDb.ensureDefaultPockets(user.id, 'east')[0];
    testDb.transactPocket({
      userId: user.id,
      server: 'east',
      pocketId: modalPocket.id,
      txType: 'allocate',
      amount: 300_000,
    });

    const cycle = testDb.createFarmingCycle({
      userId: user.id,
      server: 'east',
      city: 'Bridgewatch',
      cropId: 'T7_CORN',
      cropName: 'Corn',
      plotCount: 4,
      seedsBought: 36,
      seedCostSilver: 180_000,
      useFocus: false,
      isPremium: true,
      deductFromPocketId: modalPocket.id,
    });
    assert.equal(testDb.getPocketById(user.id, modalPocket.id)!.balance, 120_000);

    assert.equal(testDb.deleteFarmingCycle(user.id, cycle.id, true), true);
    assert.equal(testDb.getPocketById(user.id, modalPocket.id)!.balance, 300_000);

    testDb.close();
  });
});
