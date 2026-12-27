param(
    [string]$Url = "http://localhost:8080/api/agent/ingest",
    [string]$ApiKey = "",
    [ValidateSet("east", "west", "europe")]
    [string]$Server = "east",
    [int]$IntervalSeconds = 3,
    [string]$TestImage = "",
    [switch]$DebugOcr
)

$ErrorActionPreference = "Stop"

# Ensure TLS 1.2 is enabled for HTTPS endpoints in Windows PowerShell 5.1
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

# Load config.json next to script if ApiKey not passed
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$configPath = Join-Path $scriptDir "config.json"
if (-not $ApiKey -and (Test-Path $configPath)) {
    $cfg = Get-Content $configPath -Raw | ConvertFrom-Json
    if ($cfg.url) { $Url = $cfg.url }
    if ($cfg.apiKey) { $ApiKey = $cfg.apiKey }
    if ($cfg.server) { $Server = $cfg.server }
}

# Load Windows Built-in OCR + Drawing + Win32 Window APIs
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataWriter, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

Add-Type -ReferencedAssemblies System.Drawing @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class Win32Window {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    // Converts dark Albion UI text (white/silver/gold on dark bg) into crisp dark-on-white
    // for high-accuracy Windows Built-in OCR (upscales 2x up to WinRT OCR 4096px limit).
    public static byte[] PrepareForOcr(Bitmap src) {
        int scale = (src.Width <= 2000 && src.Height <= 2000) ? 2 : 1;
        int w = src.Width * scale;
        int h = src.Height * scale;
        using (var dst = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(dst)) {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(src, 0, 0, w, h);
            }
            var rect = new Rectangle(0, 0, w, h);
            var data = dst.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            int byteCount = Math.Abs(data.Stride) * h;
            byte[] buf = new byte[byteCount];
            Marshal.Copy(data.Scan0, buf, 0, byteCount);
            for (int i = 0; i < byteCount; i += 4) {
                // Luminance of RGB
                int b = buf[i];
                int gVal = buf[i + 1];
                int r = buf[i + 2];
                int lum = (r * 30 + gVal * 59 + b * 11) / 100;
                // Invert & stretch contrast gently so thin silver/gold numerals stay crisp black on white
                int inv = 255 - lum;
                if (inv > 195) inv = 255;
                else if (inv < 70) inv = 0;
                else inv = (inv - 70) * 255 / 125;
                buf[i] = (byte)inv;
                buf[i + 1] = (byte)inv;
                buf[i + 2] = (byte)inv;
                buf[i + 3] = 255;
            }
            Marshal.Copy(buf, 0, data.Scan0, byteCount);
            dst.UnlockBits(data);

            using (var ms = new MemoryStream()) {
                dst.Save(ms, ImageFormat.Png);
                return ms.ToArray();
            }
        }
    }
    public static byte[] PreparePaddedWalletCrop(Bitmap src, int x, int y, int width, int height, int targetHeight, int pad, bool highContrast) {
        if (x < 0) x = 0;
        if (y < 0) y = 0;
        if (x + width > src.Width) width = src.Width - x;
        if (y + height > src.Height) height = src.Height - y;
        if (width <= 10 || height <= 10) return null;

        double ratio = (double)targetHeight / (double)height;
        int sw = Math.Max(20, (int)Math.Round(width * ratio));
        int sh = targetHeight;
        int totalW = sw + pad * 2;
        int totalH = sh + pad * 2;
        using (var dst = new Bitmap(totalW, totalH, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(dst)) {
                g.Clear(Color.White);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(src, new Rectangle(pad, pad, sw, sh), new Rectangle(x, y, width, height), GraphicsUnit.Pixel);
            }
            var rect = new Rectangle(pad, pad, sw, sh);
            var data = dst.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            int stride = Math.Abs(data.Stride);
            int byteCount = stride * sh;
            byte[] buf = new byte[byteCount];
            Marshal.Copy(data.Scan0, buf, 0, byteCount);
            int bgCut = highContrast ? 48 : 60;
            int fgCut = highContrast ? 115 : 185;
            int range = fgCut - bgCut;
            for (int row = 0; row < sh; row++) {
                int rowOff = row * stride;
                for (int col = 0; col < sw; col++) {
                    int i = rowOff + col * 4;
                    int b = buf[i];
                    int gVal = buf[i + 1];
                    int r = buf[i + 2];
                    int lum = (r * 30 + gVal * 59 + b * 11) / 100;
                    int v;
                    if (lum <= bgCut) v = 255;
                    else if (lum >= fgCut) v = 0;
                    else v = (fgCut - lum) * 255 / range;
                    buf[i] = (byte)v;
                    buf[i + 1] = (byte)v;
                    buf[i + 2] = (byte)v;
                    buf[i + 3] = 255;
                }
            }
            Marshal.Copy(buf, 0, data.Scan0, byteCount);
            dst.UnlockBits(data);

            using (var ms = new MemoryStream()) {
                dst.Save(ms, ImageFormat.Png);
                return ms.ToArray();
            }
        }
    }
    // Crops a single wallet row and draws a crisp synthetic anchor word ("Silver" / "Gold")
    // to its left so Windows Built-in OCR never drops thin isolated numbers like "1,971,521".
    public static byte[] PrepareAnchoredRowCrop(Bitmap src, int x, int y, int width, int height, int targetHeight, string anchorWord, bool highContrast) {
        if (x < 0) x = 0;
        if (y < 0) y = 0;
        if (x + width > src.Width) width = src.Width - x;
        if (y + height > src.Height) height = src.Height - y;
        if (width <= 10 || height <= 8) return null;

        int pad = 28;
        int prefixW = 145;
        double ratio = (double)targetHeight / (double)height;
        int tw = Math.Max(20, (int)Math.Round(width * ratio));
        int th = targetHeight;
        int totalW = prefixW + tw + pad * 2;
        int totalH = th + pad * 2;

        using (var dst = new Bitmap(totalW, totalH, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(dst)) {
                g.Clear(Color.White);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(src, new Rectangle(pad + prefixW, pad, tw, th), new Rectangle(x, y, width, height), GraphicsUnit.Pixel);
            }

            var rect = new Rectangle(pad + prefixW, pad, tw, th);
            var data = dst.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            int stride = Math.Abs(data.Stride);
            int byteCount = stride * th;
            byte[] buf = new byte[byteCount];
            Marshal.Copy(data.Scan0, buf, 0, byteCount);
            int bgCut = highContrast ? 48 : 60;
            int fgCut = highContrast ? 115 : 185;
            int range = fgCut - bgCut;
            for (int row = 0; row < th; row++) {
                int rowOff = row * stride;
                for (int col = 0; col < tw; col++) {
                    int i = rowOff + col * 4;
                    int b = buf[i];
                    int gVal = buf[i + 1];
                    int r = buf[i + 2];
                    int lum = (r * 30 + gVal * 59 + b * 11) / 100;
                    int v;
                    if (lum <= bgCut) v = 255;
                    else if (lum >= fgCut) v = 0;
                    else v = (fgCut - lum) * 255 / range;
                    buf[i] = (byte)v;
                    buf[i + 1] = (byte)v;
                    buf[i + 2] = (byte)v;
                    buf[i + 3] = 255;
                }
            }
            Marshal.Copy(buf, 0, data.Scan0, byteCount);
            dst.UnlockBits(data);

            using (var g = Graphics.FromImage(dst))
            using (var font = new Font("Arial", 24, FontStyle.Bold)) {
                g.DrawString(anchorWord, font, Brushes.Black, pad + 6, pad + (th / 6));
            }

            using (var ms = new MemoryStream()) {
                dst.Save(ms, ImageFormat.Png);
                return ms.ToArray();
            }
        }
    }
}
"@

# Helper to await WinRT IAsyncOperation<T> in PowerShell 5.1
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-WinRT($WinRtTask, [Type]$ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
}

$ocrLang = [Windows.Globalization.Language]::new("en-US")
$ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($ocrLang)
if (-not $ocrEngine) {
    $ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}
if (-not $ocrEngine) {
    throw "Windows Built-in OCR engine could not be initialized."
}

function Invoke-OcrOnPngBytes([byte[]]$PngBytes) {
    $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
    $writer = [Windows.Storage.Streams.DataWriter]::new($stream)
    $writer.WriteBytes($PngBytes)
    $null = Await-WinRT ($writer.StoreAsync()) ([uint32])
    $writer.DetachStream() | Out-Null
    $writer.Dispose()
    $stream.Seek(0)

    $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await-WinRT ($ocrEngine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

    $lines = @()
    foreach ($line in $result.Lines) {
        $firstWord = $line.Words | Select-Object -First 1
        if (-not $firstWord) { continue }
        $rect = $firstWord.BoundingRect
        $lines += [PSCustomObject]@{
            Text = [string]$line.Text.Trim()
            X    = [double]$rect.X
            Y    = [double]$rect.Y
            H    = [double]$rect.Height
        }
    }

    $bitmap.Dispose()
    $stream.Dispose()
    return $lines
}

function Parse-CleanNumber([string]$Text) {
    # Extract the largest clean integer token (supports 15,120 / 5, 207, 863 / 132.072 / 271 / 132 k)
    $t = $Text.Trim()
    # Collapse spaces around thousands separators (e.g. "5, 207, 863" -> "5,207,863")
    $t = [regex]::Replace($t, '(\d)\s*([,\.])\s*(\d{3})\b', '$1$2$3')
    if ($t -match '(\d[\d,\.]*)\s*[kK]\b') {
        $num = ($Matches[1] -replace '[,\.]', '')
        if ($num -match '^\d+$') { return [int64]$num * 1000 }
    }
    $matchesAll = [regex]::Matches($t, '\d[\d,\.]*')
    if ($matchesAll.Count -eq 0) { return $null }
    $best = $null
    foreach ($m in $matchesAll) {
        $digits = ($m.Value -replace '[,\.]', '')
        if ($digits -match '^\d+$') {
            $val = [int64]$digits
            if ($null -eq $best -or $val -gt $best) { $best = $val }
        }
    }
    return $best
}

function Parse-GoldPrice([string]$Text) {
    # Gold prices in Albion are 1,000 - 99,999 Silver; the silver-coin icon touching the left
    # of the price can occasionally be OCR'd as a single extra leading digit (e.g. "615,120").
    $t = $Text.Trim()
    if ($t -match '(\d{1,2})[,\.](\d{3})\b') {
        $val = [int64]("$($Matches[1])$($Matches[2])")
        if ($val -ge 500 -and $val -le 99999) { return $val }
    }
    $n = Parse-CleanNumber $t
    if ($null -ne $n -and $n -ge 500 -and $n -le 99999) { return $n }
    return $null
}

function Parse-GetGoldOcr($Lines) {
    $fullText = ($Lines | ForEach-Object { $_.Text }) -join " "
    $hasGoldMarket = ($fullText -match "Gold Market") -or (($fullText -match "Buy Gold") -and ($fullText -match "Sell Gold")) -or (($fullText -match "Average Trade") -and ($fullText -match "You have"))
    if (-not $hasGoldMarket) { return $null }

    $goldBalance = $null
    $silverBalance = $null
    $buyGold = $null
    $sellGold = $null

    $youHave = $Lines | Where-Object { $_.Text -match "You have" } | Select-Object -First 1
    $purchaseGold = $Lines | Where-Object { $_.Text -match "Purc\s*hase|Purchase" } | Select-Object -First 1

    # 1. Pass 1 rough wallet hint (only used if Pass 2 anchored crop cannot run)
    if ($youHave) {
        $spanPx = if ($purchaseGold -and $purchaseGold.Y -gt ($youHave.Y + 40)) {
            $purchaseGold.Y - $youHave.Y
        } else {
            [Math]::Max(180, $youHave.H * 9)
        }
        $splitY = $youHave.Y + ($spanPx * 0.48)
        $maxDx = [Math]::Max(200, $spanPx * 0.9)

        $candidates = $Lines | Where-Object {
            $_.Y -gt ($youHave.Y + ($spanPx * 0.12)) -and
            $_.Y -lt ($youHave.Y + ($spanPx * 0.85)) -and
            [Math]::Abs($_.X - $youHave.X) -lt $maxDx -and
            ($_.Text -match '\d') -and
            ($_.Text -notmatch 'Purchase|Gold Market|24\s*h|18\s*h|12\s*h|6\s*h')
        } | Sort-Object Y

        foreach ($c in $candidates) {
            $n = Parse-CleanNumber $c.Text
            if ($null -eq $n) { continue }
            if ($c.Y -lt $splitY -and $null -eq $goldBalance) {
                $goldBalance = $n
            } elseif ($c.Y -ge $splitY -and $null -eq $silverBalance) {
                $silverBalance = $n
            }
        }
    }

    # 2. Buy Gold with Silver
    $buyAnchor = $Lines | Where-Object { $_.Text -match "Buy Gold" } | Select-Object -First 1
    if ($buyAnchor) {
        $maxDy = [Math]::Max(220, $buyAnchor.H * 8)
        $maxDx = [Math]::Max(240, $buyAnchor.H * 9)
        $buyCand = $Lines | Where-Object {
            $_.Y -gt ($buyAnchor.Y + 4) -and
            $_.Y -lt ($buyAnchor.Y + $maxDy) -and
            [Math]::Abs($_.X - $buyAnchor.X) -lt $maxDx -and
            ($_.Text -match '\d[\d,\.]{2,}')
        } | Sort-Object Y | Select-Object -First 1
        if ($buyCand) {
            $val = Parse-GoldPrice $buyCand.Text
            if ($null -ne $val) { $buyGold = $val }
        }
    }

    # 3. Sell Gold for Silver
    $sellAnchor = $Lines | Where-Object { $_.Text -match "Sell Gold" } | Select-Object -First 1
    if ($sellAnchor) {
        $maxDy = [Math]::Max(220, $sellAnchor.H * 8)
        $maxDx = [Math]::Max(240, $sellAnchor.H * 9)
        $sellCand = $Lines | Where-Object {
            $_.Y -gt ($sellAnchor.Y + 4) -and
            $_.Y -lt ($sellAnchor.Y + $maxDy) -and
            [Math]::Abs($_.X - $sellAnchor.X) -lt $maxDx -and
            ($_.Text -match '\d[\d,\.]{2,}')
        } | Sort-Object Y | Select-Object -First 1
        if ($sellCand) {
            $val = Parse-GoldPrice $sellCand.Text
            if ($null -ne $val) { $sellGold = $val }
        }
    }

    if ($null -eq $youHave -and $null -eq $buyGold) {
        return $null
    }

    return [PSCustomObject]@{
        GoldBalance      = $goldBalance
        SilverBalance    = $silverBalance
        LiveGoldBuy      = $buyGold
        LiveGoldSell     = $sellGold
        YouHaveRect      = $youHave
        PurchaseGoldRect = $purchaseGold
    }
}

function Enhance-WalletWithCrop($Bitmap, $Parsed) {
    if (-not $Parsed -or -not $Parsed.YouHaveRect) { return $Parsed }

    $pass1Scale = if ($Bitmap.Width -le 2000 -and $Bitmap.Height -le 2000) { 2.0 } else { 1.0 }
    $yh = $Parsed.YouHaveRect
    $origX = [int]($yh.X / $pass1Scale)
    $origY = [int]($yh.Y / $pass1Scale)
    $origH = [Math]::Max(10, [int]($yh.H / $pass1Scale))

    # Vertical span between "You have:" and "Purchase Gold:" gives exact geometry across all resolutions
    $span = if ($Parsed.PurchaseGoldRect -and $Parsed.PurchaseGoldRect.Y -gt ($yh.Y + 40)) {
        [int](($Parsed.PurchaseGoldRect.Y - $yh.Y) / $pass1Scale)
    } else {
        [int]($origH * 9.5)
    }

    # Try tight width (0.96x) first; if Silver is still missing or truncated (<1000), widen to 1.25x & try 3x/4x/2x
    $cropX = $origX + [int]($span * 0.16)
    $cropY = $origY + [int]($span * 0.18)
    $cropH = [int]($span * 0.62)
    $pad = 32

    $bestGold = $Parsed.GoldBalance
    $bestSilver = $null

    # Primary: Dedicated Silver row crop with synthetic "Silver" anchor word (defeats Windows OCR dropping isolated digits)
    $silverY = $origY + [int]($span * 0.44)
    $silverH = [int]($span * 0.34)
    $silverW = [int]($span * 1.12)
    foreach ($hc in @($true, $false)) {
        $rowBytes = [Win32Window]::PrepareAnchoredRowCrop($Bitmap, $cropX, $silverY, $silverW, $silverH, 64, "Silver", $hc)
        if (-not $rowBytes) { continue }
        $rowLines = Invoke-OcrOnPngBytes $rowBytes
        foreach ($rl in $rowLines) {
            if ($rl.Text -match '^\s*Silver\s*$') { continue }
            $n = Parse-CleanNumber ($rl.Text -replace '(?i)Silver', '')
            if ($null -ne $n -and ($null -eq $bestSilver -or $n -gt $bestSilver)) {
                $bestSilver = $n
            }
        }
        if ($null -ne $bestSilver -and $bestSilver -ge 1000) { break }
    }

    # Dedicated Gold row crop if Pass 1 did not already find Gold
    if ($null -eq $bestGold) {
        $goldY = $origY + [int]($span * 0.16)
        $goldH = [int]($span * 0.30)
        $goldW = [int]($span * 0.96)
        foreach ($hc in @($true, $false)) {
            $rowBytes = [Win32Window]::PrepareAnchoredRowCrop($Bitmap, $cropX, $goldY, $goldW, $goldH, 64, "Gold", $hc)
            if (-not $rowBytes) { continue }
            $rowLines = Invoke-OcrOnPngBytes $rowBytes
            foreach ($rl in $rowLines) {
                if ($rl.Text -match '^\s*Gold\s*$') { continue }
                $n = Parse-CleanNumber ($rl.Text -replace '(?i)Gold', '')
                if ($null -ne $n) { $bestGold = $n; break }
            }
            if ($null -ne $bestGold) { break }
        }
    }

    # Fallback: Combined 2-row padded crop if Silver is still missing
    if ($null -eq $bestSilver) {
        $attempts = @(
            @{ WFactor = 1.04; TargetH = 135; HighContrast = $true },
            @{ WFactor = 0.96; TargetH = 135; HighContrast = $false },
            @{ WFactor = 1.04; TargetH = 115; HighContrast = $true }
        )
        foreach ($att in $attempts) {
            $cropW = [int]($span * $att.WFactor)
            $th = $att.TargetH
            $cropBytes = [Win32Window]::PreparePaddedWalletCrop($Bitmap, $cropX, $cropY, $cropW, $cropH, $th, $pad, $att.HighContrast)
            if (-not $cropBytes) { continue }

            $cropLines = Invoke-OcrOnPngBytes $cropBytes
            $midY = $pad + ($th * 0.46)
            foreach ($cl in ($cropLines | Sort-Object Y)) {
                $n = Parse-CleanNumber $cl.Text
                if ($null -eq $n) { continue }
                $lineCenterY = $cl.Y + ($cl.H * 0.5)
                if ($lineCenterY -lt $midY) {
                    if ($null -eq $bestGold) { $bestGold = $n }
                } else {
                    if ($null -eq $bestSilver -or $n -gt $bestSilver) { $bestSilver = $n }
                }
            }
            if ($null -ne $bestSilver -and $bestSilver -ge 1000) { break }
        }
    }

    if ($null -eq $bestSilver) { $bestSilver = $Parsed.SilverBalance }

    # If Silver row is clearly detected and Gold row above it is empty (e.g. single digit "0"), Gold is 0
    if ($null -ne $bestSilver -and $null -eq $bestGold) {
        $bestGold = 0
    }

    $Parsed.GoldBalance = $bestGold
    $Parsed.SilverBalance = $bestSilver
    return $Parsed
}

function Send-AlbionHubSync($Parsed) {
    if (-not $ApiKey) {
        Write-Host "[Watcher] Dry-run (no -ApiKey provided): Gold=$($Parsed.GoldBalance) Silver=$($Parsed.SilverBalance) Buy=$($Parsed.LiveGoldBuy) Sell=$($Parsed.LiveGoldSell)"
        return $true
    }

    $bodyObj = @{
        server = $Server
        source = "ocr-watcher"
    }
    if ($null -ne $Parsed.GoldBalance)   { $bodyObj.goldBalance = $Parsed.GoldBalance }
    if ($null -ne $Parsed.SilverBalance) { $bodyObj.silverBalance = $Parsed.SilverBalance }
    if ($null -ne $Parsed.LiveGoldBuy -and $null -ne $Parsed.LiveGoldSell -and $Parsed.LiveGoldBuy -ge $Parsed.LiveGoldSell) {
        $bodyObj.liveGoldBuy = $Parsed.LiveGoldBuy
        $bodyObj.liveGoldSell = $Parsed.LiveGoldSell
    }

    $json = $bodyObj | ConvertTo-Json -Compress
    try {
        $res = Invoke-RestMethod -Method Post -Uri $Url -Headers @{ "X-Agent-Key" = $ApiKey } -ContentType "application/json" -Body $json -TimeoutSec 8
        Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Synced -> Gold=$($Parsed.GoldBalance) | Silver=$($Parsed.SilverBalance) | Spread=$($res.calibration.spreadPercent)%"
        return $true
    } catch {
        Write-Warning "[$(Get-Date -Format 'HH:mm:ss')] Sync failed: $($_.Exception.Message)"
        return $false
    }
}

# --- Test Image Mode ---
if ($TestImage) {
    if (-not (Test-Path $TestImage)) { throw "TestImage not found: $TestImage" }
    $bmp = New-Object System.Drawing.Bitmap((Resolve-Path $TestImage).Path)
    $bytes = [Win32Window]::PrepareForOcr($bmp)

    $lines = Invoke-OcrOnPngBytes $bytes
    if ($DebugOcr) {
        Write-Host "OCR_LINE_COUNT: $($lines.Count)"
        foreach ($l in $lines) {
            Write-Host ("  X={0,4} Y={1,4} | {2}" -f [int]$l.X, [int]$l.Y, $l.Text)
        }
    }
    $parsed = Parse-GetGoldOcr $lines
    if ($parsed) {
        $parsed = Enhance-WalletWithCrop $bmp $parsed
    }
    $bmp.Dispose()
    if (-not $parsed) {
        Write-Host "OCR did not detect 'Get Gold!' window."
        exit 1
    }
    Write-Host "OCR_PARSED: Gold=$($parsed.GoldBalance) | Silver=$($parsed.SilverBalance) | Buy=$($parsed.LiveGoldBuy) | Sell=$($parsed.LiveGoldSell)"
    if ($ApiKey) { $null = Send-AlbionHubSync $parsed }
    exit 0
}

# --- Live Background Watcher Mode ---
Write-Host "[AlbionHub Watcher v1.8] Running (Windows Built-in OCR, passive, ToS-safe)"
Write-Host "[AlbionHub Watcher] Target: $Url | Server: $Server | Interval: ${IntervalSeconds}s"
Write-Host "[AlbionHub Watcher] Open 'Get Gold!' in Albion Online to auto-sync your Wallet & Spread..."

$lastSignature = ""
while ($true) {
    try {
        $hwnd = [Win32Window]::GetForegroundWindow()
        if ($hwnd -ne [IntPtr]::Zero) {
            [uint32]$procId = 0
            [Win32Window]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
            $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
            if ($proc -and $proc.ProcessName -match "Albion-Online") {
                $rect = New-Object Win32Window+RECT
                if ([Win32Window]::GetWindowRect($hwnd, [ref]$rect)) {
                    $w = $rect.Right - $rect.Left
                    $h = $rect.Bottom - $rect.Top
                    if ($w -gt 400 -and $h -gt 300) {
                        $bmp = New-Object System.Drawing.Bitmap($w, $h)
                        $gfx = [System.Drawing.Graphics]::FromImage($bmp)
                        $gfx.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bmp.Size)
                        $gfx.Dispose()

                        $bytes = [Win32Window]::PrepareForOcr($bmp)

                        $lines = Invoke-OcrOnPngBytes $bytes
                        $parsed = Parse-GetGoldOcr $lines
                        if ($parsed) {
                            $parsed = Enhance-WalletWithCrop $bmp $parsed
                        }
                        $bmp.Dispose()
                        if ($parsed) {
                            $sig = "$($parsed.GoldBalance)|$($parsed.SilverBalance)|$($parsed.LiveGoldBuy)|$($parsed.LiveGoldSell)"
                            if ($sig -ne $lastSignature) {
                                $ok = Send-AlbionHubSync $parsed
                                if ($ok) {
                                    $lastSignature = $sig
                                }
                            }
                        }
                    }
                }
            }
        }
    } catch {
        # Keep watcher alive across transient window switches
    }
    Start-Sleep -Seconds $IntervalSeconds
}
