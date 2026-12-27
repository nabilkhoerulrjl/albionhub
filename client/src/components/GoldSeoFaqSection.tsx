import { useState } from 'react';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'what-is-albionhub',
    question: 'What is AlbionHub Economy Suite?',
    answer:
      'AlbionHub Economy Suite is a web-based Albion Online market companion designed like a modern trading terminal. It provides long-term Albion Online Gold price history beyond the in-game 4-week limit, interactive Baseline, Candlestick, and Area charts with SMA 7D/14D/30D overlays, a Gold Profit & Loss calculator, a personal Trade Journal, and 24/7 Discord price alerts.',
  },
  {
    id: 'how-prices-tracked',
    question:
      'How are Albion Online Gold prices (Buy Ask & Sell Bid) tracked across Asia, Americas, and Europe?',
    answer:
      'AlbionHub archives hourly Gold to Silver exchange averages from the Albion Online Data Project (AODP) across Asia (East), Americas (West), and Europe servers. Estimated Buy Gold (Ask) and Sell Gold (Bid) rates are automatically calculated from the latest AODP average using each server’s calibrated in-game spread.',
  },
  {
    id: 'how-to-use-pnl',
    question: 'How to use the Gold Profit & Loss (P&L) Calculator?',
    answer:
      'Enter the Gold Amount you plan to buy, click Use Buy Ask to load the current buy rate (or enter your own entry price), and choose a Target Sell price or quick +3%, +5%, or +10% preset. AlbionHub immediately calculates Capital Required, Break-Even Sell price, Estimated Net Profit/Loss, and ROI %, and lets you log the buy straight into your Trade Journal.',
  },
  {
    id: 'upcoming-tools',
    question:
      'What upcoming Albion Market tools are planned (Market Items, Refining, Crafting, Black Market & Transport)?',
    answer:
      'Following the Gold Market module, AlbionHub Economy Suite is expanding with Market Items cross-city price comparisons, a Refining profit calculator with Return Rate and Focus support, a Crafting margin & journal optimizer, and Black Market & Transport arbitrage tools for Caerleon runs.',
  },
];

export function GoldSeoFaqSection() {
  const [openId, setOpenId] = useState<string | null>(null);

  const toggle = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section
      className="metis-card p-3 mt-3"
      aria-labelledby="albionhub-faq-heading"
    >
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <div>
          <h2 id="albionhub-faq-heading" className="h6 mb-0 fw-bold d-flex align-items-center gap-2">
            <i className="bi bi-question-circle-fill text-primary" />
            Albion Online Gold Market Guide &amp; FAQ
          </h2>
          <p className="text-body-secondary mb-0 mt-1" style={{ fontSize: '0.78rem' }}>
            Quick reference on AlbionHub Gold to Silver exchange tracking across Asia (East),
            Americas (West), and Europe servers.
          </p>
        </div>
      </div>

      <div className="d-flex flex-column gap-2 mt-2">
        {FAQ_ITEMS.map((item) => {
          const isOpen = openId === item.id;
          return (
            <div
              key={item.id}
              className="rounded-2 border overflow-hidden"
              style={{
                borderColor: 'var(--hairline)',
                backgroundColor: 'var(--surface-sunken)',
              }}
            >
              <h3 className="mb-0" style={{ fontSize: '0.84rem' }}>
                <button
                  type="button"
                  className="w-100 d-flex align-items-center justify-content-between gap-2 px-3 py-2 bg-transparent border-0 text-start fw-semibold"
                  style={{ color: 'var(--ink-primary)', fontSize: '0.84rem' }}
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${item.id}`}
                  onClick={() => toggle(item.id)}
                >
                  <span>{item.question}</span>
                  <i
                    className={`bi ${isOpen ? 'bi-chevron-up' : 'bi-chevron-down'} text-body-secondary flex-shrink-0`}
                  />
                </button>
              </h3>
              {isOpen && (
                <div
                  id={`faq-panel-${item.id}`}
                  className="px-3 pb-3 pt-1 text-body-secondary"
                  style={{ fontSize: '0.8rem', lineHeight: 1.55 }}
                >
                  {item.answer}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
