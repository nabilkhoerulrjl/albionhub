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
    public static byte[] PrepareCropEnhanced(Bitmap src, int x, int y, int width, int height, int scale, bool invert) {
        if (x < 0) x = 0;
        if (y < 0) y = 0;
        if (x + width > src.Width) width = src.Width - x;
        if (y + height > src.Height) height = src.Height - y;
        if (width <= 10 || height <= 10) return null;

        int w = width * scale;
        int h = height * scale;
        using (var dst = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(dst)) {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.DrawImage(src, new Rectangle(0, 0, w, h), new Rectangle(x, y, width, height), GraphicsUnit.Pixel);
            }
            if (invert) {
                var rect = new Rectangle(0, 0, w, h);
                var data = dst.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
                int byteCount = Math.Abs(data.Stride) * h;
                byte[] buf = new byte[byteCount];
                Marshal.Copy(data.Scan0, buf, 0, byteCount);
                for (int i = 0; i < byteCount; i += 4) {
                    int b = buf[i];
                    int gVal = buf[i + 1];
                    int r = buf[i + 2];
                    int lum = (r * 30 + gVal * 59 + b * 11) / 100;
                    // Gentle invert (no harsh clipping so thin grey silver text stays intact)
                    int inv = 255 - lum;
                    if (inv > 215) inv = 255;
                    else if (inv < 45) inv = 0;
                    else inv = (inv - 45) * 255 / 170;
                    buf[i] = (byte)inv;
                    buf[i + 1] = (byte)inv;
                    buf[i + 2] = (byte)inv;
                    buf[i + 3] = 255;
                }
                Marshal.Copy(buf, 0, data.Scan0, byteCount);
                dst.UnlockBits(data);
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

    # 1. Wallet: below "You have" (scale search box proportionally with line height)
    $youHave = $Lines | Where-Object { $_.Text -match "You have" } | Select-Object -First 1
    if ($youHave) {
        $maxDy = [Math]::Max(260, $youHave.H * 9)
        $maxDx = [Math]::Max(220, $youHave.H * 8)
        $candidates = $Lines | Where-Object {
            $_.Y -gt ($youHave.Y + 4) -and
            $_.Y -lt ($youHave.Y + $maxDy) -and
            [Math]::Abs($_.X - $youHave.X) -lt $maxDx -and
            ($_.Text -match '\d') -and
            ($_.Text -notmatch 'Purchase|Gold Market|24\s*h|18\s*h|12\s*h|6\s*h')
        } | Sort-Object Y

        $nums = @()
        foreach ($c in $candidates) {
            $n = Parse-CleanNumber $c.Text
            if ($null -ne $n) { $nums += $n }
        }
        if ($nums.Count -ge 1) { $goldBalance = $nums[0] }
        if ($nums.Count -ge 2) { $silverBalance = $nums[1] }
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

    if ($null -eq $goldBalance -and $null -eq $silverBalance -and $null -eq $buyGold) {
        return $null
    }

    return [PSCustomObject]@{
        GoldBalance   = $goldBalance
        SilverBalance = $silverBalance
        LiveGoldBuy   = $buyGold
        LiveGoldSell  = $sellGold
        YouHaveRect   = $youHave
    }
}

function Enhance-WalletWithCrop($Bitmap, $Parsed) {
    if (-not $Parsed -or -not $Parsed.YouHaveRect) { return $Parsed }
    if ($null -ne $Parsed.GoldBalance -and $null -ne $Parsed.SilverBalance) { return $Parsed }

    $pass1Scale = if ($Bitmap.Width -le 2000 -and $Bitmap.Height -le 2000) { 2.0 } else { 1.0 }
    $yh = $Parsed.YouHaveRect
    $origX = [int]($yh.X / $pass1Scale)
    $origY = [int]($yh.Y / $pass1Scale)
    $origH = [Math]::Max(10, [int]($yh.H / $pass1Scale))

    # Crop right below "You have:" (keep width tight so it never overlaps the chart on the right)
    $cropX = [Math]::Max(0, $origX - [int]($origH * 0.5))
    $cropY = [Math]::Max(0, $origY + [int]($origH * 0.8))
    $cropW = [int]($origH * 14)
    $cropH = [int]($origH * 7)

    # Use raw color 4x (then 3x fallback) on the wallet box — avoids inverted coin icons being misread as digits
    $attempts = @(
        @{ Scale = 4; Invert = $false },
        @{ Scale = 3; Invert = $false }
    )

    $debugSummary = @()
    foreach ($att in $attempts) {
        $cropBytes = [Win32Window]::PrepareCropEnhanced($Bitmap, $cropX, $cropY, $cropW, $cropH, $att.Scale, $att.Invert)
        if (-not $cropBytes) { continue }

        $cropLines = Invoke-OcrOnPngBytes $cropBytes
        $rawTexts = ($cropLines | ForEach-Object { $_.Text }) -join " | "
        $debugSummary += "s$($att.Scale)=[$rawTexts]"

        $nums = @()
        foreach ($cl in ($cropLines | Sort-Object Y)) {
            if ($cl.Text -match 'Purchase|Gold Market|You have') { continue }
            $n = Parse-CleanNumber $cl.Text
            if ($null -ne $n) {
                $nums += [PSCustomObject]@{ Value = $n; Y = $cl.Y }
            }
        }

        if ($nums.Count -ge 2) {
            # If we already know GoldBalance from Pass 1, locate it and take the line strictly below it as Silver
            if ($null -ne $Parsed.GoldBalance) {
                $goldIdx = -1
                for ($idx = 0; $idx -lt $nums.Count; $idx++) {
                    if ($nums[$idx].Value -eq $Parsed.GoldBalance) { $goldIdx = $idx; break }
                }
                if ($goldIdx -ge 0 -and ($goldIdx + 1) -lt $nums.Count) {
                    $Parsed.SilverBalance = $nums[$goldIdx + 1].Value
                } elseif ($nums[1].Value -ne $Parsed.GoldBalance) {
                    $Parsed.SilverBalance = $nums[1].Value
                }
            } else {
                $Parsed.GoldBalance = $nums[0].Value
                $Parsed.SilverBalance = $nums[1].Value
            }
        } elseif ($nums.Count -eq 1) {
            if ($null -ne $Parsed.GoldBalance -and $null -eq $Parsed.SilverBalance -and $nums[0].Value -ne $Parsed.GoldBalance) {
                $Parsed.SilverBalance = $nums[0].Value
            } elseif ($null -eq $Parsed.GoldBalance) {
                $Parsed.GoldBalance = $nums[0].Value
            }
        }

        if ($null -ne $Parsed.GoldBalance -and $null -ne $Parsed.SilverBalance) {
            break
        }
    }

    if ($null -eq $Parsed.SilverBalance) {
        Write-Host "[Debug] Wallet crop ($($Bitmap.Width)x$($Bitmap.Height) box ${cropX},${cropY},${cropW}x${cropH}): $($debugSummary -join '; ')"
    }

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
Write-Host "[AlbionHub Watcher v1.4] Running (Windows Built-in OCR, passive, ToS-safe)"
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
