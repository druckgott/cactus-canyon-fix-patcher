# Writes a card image raw onto a removable disk and checks it by reading it back,
# or (mode "backup") makes an empty FAT32 card for the settings backup of the machine.
# Started by the app with administrator rights (UAC), one job per start.
#   -Job  JSON file: disk (number), size (bytes), model, and either image (path) and sha1 (of the image) or mode "backup"
#   -Log  progress file the app reads: "write <done> <total>", "verify <done> <total>", "ok <sha1>", "eject ok|<text>" or "error <code> <text>"
# The helper checks the disk itself and does not trust the app: an SD card (same rule as src/core/disks.ts),
# not system/boot, same size and model as chosen, not read only, large enough.
param([Parameter(Mandatory)][string]$Job, [Parameter(Mandatory)][string]$Log)
$ErrorActionPreference = 'Stop'

function Say([string]$line) { Add-Content -LiteralPath $Log -Value $line -Encoding UTF8 }
class Stop : Exception { [string]$Code; Stop([string]$code, [string]$text) : base($text) { $this.Code = $code } }
function Fail([string]$code, [string]$text) { throw [Stop]::new($code, $text) }

Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class CcfpDisk {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint mode, uint flags, IntPtr tmpl);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, IntPtr inBuf, uint inLen, IntPtr outBuf, uint outLen, out uint got, IntPtr ov);
  // read and write, shared, open existing, write through
  public static SafeFileHandle Open(string name) {
    var h = CreateFile(name, 0xC0000000, 3, IntPtr.Zero, 3, 0x80000000, IntPtr.Zero);
    if (h.IsInvalid) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), name);
    return h;
  }
  // lock and dismount a volume so Windows keeps its hands off while the disk is written
  public static void Release(SafeFileHandle h, string name) {
    uint got;
    foreach (uint code in new uint[] { 0x90018, 0x90020 })
      if (!DeviceIoControl(h, code, IntPtr.Zero, 0, IntPtr.Zero, 0, out got, IntPtr.Zero))
        throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), name);
  }
  // eject the card while its volumes are still locked, so Windows does not mount and change the new partitions; null or the error
  public static string Eject(SafeFileHandle h) {
    uint got;
    IntPtr keep = Marshal.AllocHGlobal(1);
    try {
      Marshal.WriteByte(keep, 0); // allow removal
      if (DeviceIoControl(h, 0x2D4804, keep, 1, IntPtr.Zero, 0, out got, IntPtr.Zero) &&
          DeviceIoControl(h, 0x2D4808, IntPtr.Zero, 0, IntPtr.Zero, 0, out got, IntPtr.Zero)) return null;
      return new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()).Message;
    } finally { Marshal.FreeHGlobal(keep); }
  }
  // offset of the first differing byte, or -1
  public static long FirstDiff(byte[] a, byte[] b, int n) {
    for (int i = 0; i < n; i++) if (a[i] != b[i]) return i;
    return -1;
  }
}
"@

$volumes = @()
$disk = $null
try {
    $j = Get-Content -LiteralPath $Job -Raw -Encoding UTF8 | ConvertFrom-Json
    $number = [int]$j.disk
    $d = Get-Disk -Number $number
    $backup = $j.mode -eq 'backup'
    $length = if ($backup) { 64MB } else { (Get-Item -LiteralPath $j.image).Length }

    $w = Get-CimInstance Win32_DiskDrive -Filter "Index=$number"
    $sd = "$($d.BusType)" -in @('SD', 'MMC') -or ($w.MediaType -eq 'Removable Media' -and $w.Model -match '\b(micro ?)?(sd|sdhc|sdxc|mmc)\b|card')
    if (-not $sd) { Fail 'notRemovable' "Bus $($d.BusType), $($w.Model)" }
    if ($d.IsSystem -or $d.IsBoot) { Fail 'notRemovable' 'system or boot disk' }
    $model = if ($w.Model) { $w.Model } else { $d.FriendlyName }
    if ([int64]$d.Size -ne [int64]$j.size -or $model -ne $j.model) { Fail 'diskChanged' "$model $($d.Size)" }
    if ($d.IsReadOnly) { Fail 'readOnly' 'write protected' }
    if ($length -gt $d.Size -or ($length % 512) -ne 0) { Fail 'tooSmall' "image $length, disk $($d.Size)" }

    if ($backup) {
        # one primary FAT32 partition; Windows formats FAT32 up to 32 GB, so a larger card gets a 32 GB partition
        $mb = [int64][Math]::Min(($d.Size - 2MB) / 1MB, 32GB / 1MB - 2)
        # commands on standard input, not in a file another program could swap before diskpart runs as administrator
        $out = "select disk $number`nclean`ncreate partition primary size=$mb`nformat fs=fat32 quick label=BACKUP`nassign`nexit`n" | & (Join-Path ([Environment]::SystemDirectory) 'diskpart.exe') 2>&1 | Out-String
        # diskpart does not reliably report errors through its exit code when fed on standard input: check the result itself
        $fat = Get-Partition -DiskNumber $number -ErrorAction SilentlyContinue | Get-Volume -ErrorAction SilentlyContinue | Where-Object FileSystem -eq 'FAT32'
        if ($LASTEXITCODE -ne 0 -or -not $fat) { Fail 'io' (($out -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 2) -join ' ') }
        Say "ok backup"
        return
    }

    foreach ($p in Get-Partition -DiskNumber $number -ErrorAction SilentlyContinue) {
        foreach ($path in $p.AccessPaths) {
            if ($path -like '\\?\Volume*') {
                $name = $path.TrimEnd('\') -replace '^\\\\\?\\', '\\.\'
                $h = [CcfpDisk]::Open($name); $volumes += $h; [CcfpDisk]::Release($h, $name)
            }
        }
    }

    $block = 4MB
    $disk = New-Object IO.FileStream([CcfpDisk]::Open("\\.\PhysicalDrive$number"), [IO.FileAccess]::ReadWrite)
    $a = New-Object byte[] $block
    $b = New-Object byte[] $block

    $src = [IO.File]::OpenRead($j.image)
    try {
        $done = [int64]0
        while (($n = $src.Read($a, 0, $block)) -gt 0) {
            $disk.Write($a, 0, $n); $done += $n
            if (($done % 64MB) -eq 0) { Say "write $done $length" }
        }
        $disk.Flush()
        Say "write $length $length"
    } finally { $src.Close() }

    # read back: block by block against the image, and the SHA1 of what is on the card
    $sha = [Security.Cryptography.SHA1]::Create()
    $src = [IO.File]::OpenRead($j.image)
    try {
        $disk.Position = 0
        $done = [int64]0
        while ($done -lt $length) {
            $want = [int][Math]::Min([int64]$block, $length - $done)
            $got = 0
            while ($got -lt $want) { $n = $disk.Read($a, $got, $want - $got); if ($n -le 0) { Fail 'io' "read stopped at $($done + $got)" }; $got += $n }
            $got = 0
            while ($got -lt $want) { $got += $src.Read($b, $got, $want - $got) }
            $at = [CcfpDisk]::FirstDiff($a, $b, $want)
            if ($at -ge 0) { Fail 'mismatch' ('sector {0}' -f [int64](($done + $at) / 512)) }
            [void]$sha.TransformBlock($a, 0, $want, $null, 0)
            $done += $want
            if (($done % 64MB) -eq 0) { Say "verify $done $length" }
        }
        [void]$sha.TransformFinalBlock($a, 0, 0)
    } finally { $src.Close() }
    $hex = -join ($sha.Hash | ForEach-Object { $_.ToString('x2') })
    if ($hex -ne $j.sha1) { Fail 'mismatch' "sha1 $hex" }
    Say "verify $length $length"
    Say "ok $hex"
    $why = [CcfpDisk]::Eject($disk.SafeFileHandle)
    Say "eject $(if ($why) { $why } else { 'ok' })"
} catch [Stop] {
    Say "error $($_.Exception.Code) $($_.Exception.Message)"
} catch {
    $e = $_.Exception
    while ($e.InnerException) { $e = $e.InnerException }
    Say "error io $($e.Message)"
} finally {
    if ($disk) { $disk.Dispose() }
    foreach ($h in $volumes) { $h.Dispose() }
}
