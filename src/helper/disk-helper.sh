# Writes a card image raw onto an SD card and checks it by reading it back, or (mode "backup") makes an empty
# FAT32 card for the settings backup. macOS and Linux; the app runs it as root (osascript / pkexec) with
# bash -c "<this script>" ccfp <device> <size> <model> <image|-> <sha1|backup> <log>
# Progress lines as with the Windows helper: "write <done> <total>", "verify <done> <total>", "ok <sha1>",
# "eject ok|<text>", "error <code> <text>". The helper checks the disk itself and does not trust the app.
set -u
dev=$1 size=$2 model=$3 image=$4 sha=$5 log=$6
say() { printf '%s\n' "$1" >> "$log"; }
fail() { say "error $1 $2"; exit 0; }
os=$(uname -s)
sd_model() { printf '%s' "$1" | grep -Eiq '(^|[^a-z])(micro ?)?(sd|sdhc|sdxc|mmc)([^a-z]|$)|card|reader|storage device'; }

# --- the disk: an SD card, not the system disk, same size and model as chosen
if [ "$os" = Darwin ]; then
  case $dev in /dev/disk[0-9]|/dev/disk[0-9][0-9]) ;; *) fail notRemovable "$dev" ;; esac
  info=$(diskutil info -plist "$dev" 2>/dev/null) || fail diskChanged "$dev"
  get() { printf '%s' "$info" | plutil -extract "$1" raw -o - - 2>/dev/null; }
  real_size=$(get TotalSize); real_model=$(get MediaName); bus=$(get BusProtocol)
  if [ "$bus" != "Secure Digital" ]; then
    [ "$(get Internal)" = false ] && [ "$(get RemovableMedia)" = true ] && [ "$bus" = USB ] && sd_model "$real_model" || fail notRemovable "$bus $real_model"
  fi
  [ "$(get WritableMedia)" = true ] || fail readOnly 'write protected'
  # the system volume never lives on the chosen disk
  root_disk=$(diskutil info -plist / | plutil -extract ParentWholeDisk raw -o - - 2>/dev/null)
  [ "/dev/$root_disk" != "$dev" ] || fail notRemovable 'system disk'
  raw=${dev/disk/rdisk}
else
  case $dev in /dev/sd[a-z]|/dev/sd[a-z][a-z]|/dev/mmcblk[0-9]|/dev/mmcblk[0-9][0-9]) ;; *) fail notRemovable "$dev" ;; esac
  line=$(lsblk -dnb -o SIZE,RM,RO,TRAN,MODEL "$dev" 2>/dev/null) || fail diskChanged "$dev"
  read -r real_size rm ro tran real_model <<< "$line"
  if [ "$tran" = usb ] || [ "$tran" = mmc ]; then :; else real_model="$tran $real_model"; tran=; fi
  case $dev in /dev/mmcblk*) ;; *) [ "$rm" = 1 ] && [ "$tran" = usb ] && sd_model "$real_model" || fail notRemovable "$tran $real_model" ;; esac
  [ "$ro" = 0 ] || fail readOnly 'write protected'
  lsblk -nr -o MOUNTPOINT "$dev" | grep -Eqx '/|/boot|/boot/efi|/home|/usr|/var|\[SWAP\]' && fail notRemovable 'system disk'
  raw=$dev
fi
real_model=$(printf '%s' "$real_model" | sed 's/[[:space:]]*$//')
[ "$real_size" = "$size" ] && [ "$real_model" = "$model" ] || fail diskChanged "$real_model $real_size"

# --- let go of the card: unmount everything on it
if [ "$os" = Darwin ]; then
  diskutil unmountDisk force "$dev" >/dev/null 2>&1 || fail io "unmount $dev"
else
  for p in $(lsblk -nr -o PATH,MOUNTPOINT "$dev" | awk '$2 != "" { print $1 }'); do umount "$p" || fail io "unmount $p"; done
fi

eject() {
  if [ "$os" = Darwin ]; then out=$(diskutil eject "$dev" 2>&1); else out=$(eject "$dev" 2>&1 || udisksctl power-off -b "$dev" 2>&1); fi
  if [ $? -eq 0 ]; then say 'eject ok'; else say "eject $(printf '%s' "$out" | tail -n 1)"; fi
}

if [ "$sha" = backup ]; then
  if [ "$os" = Darwin ]; then
    diskutil eraseDisk FAT32 BACKUP MBRFormat "$dev" >/dev/null 2>&1 || fail io 'diskutil eraseDisk failed'
  else
    command -v mkfs.vfat >/dev/null || fail io 'mkfs.vfat missing (package dosfstools)'
    wipefs -a "$dev" >/dev/null 2>&1
    printf 'label: dos\n,,c\n' | sfdisk -q "$dev" >/dev/null 2>&1 || fail io 'sfdisk failed'
    partprobe "$dev" 2>/dev/null; udevadm settle 2>/dev/null
    part=${dev}1; case $dev in /dev/mmcblk*) part=${dev}p1 ;; esac
    mkfs.vfat -F 32 -n BACKUP "$part" >/dev/null 2>&1 || fail io 'mkfs.vfat failed'
  fi
  say 'ok backup'
  exit 0
fi

# --- write in 64 MiB steps, then read the image's length back and compare the SHA1
[ -f "$image" ] || fail io "image missing: $image"
if [ "$os" = Darwin ]; then total=$(stat -f %z "$image"); else total=$(stat -c %s "$image"); fi
[ "$total" -le "$real_size" ] || fail tooSmall "image $total, disk $real_size"
bs=4194304
blocks=$(( (total + bs - 1) / bs ))
i=0
while [ $i -lt $blocks ]; do
  n=16; [ $((i + n)) -gt $blocks ] && n=$((blocks - i))
  err=$(dd if="$image" of="$raw" bs=$bs skip=$i seek=$i count=$n conv=notrunc 2>&1 >/dev/null) || fail io "write at $((i * bs)): $(printf '%s' "$err" | head -n 1)"
  i=$((i + n)); done=$((i * bs)); [ $done -gt "$total" ] && done=$total
  say "write $done $total"
done
sync

say "verify 0 $total"
# Linux reads past the page cache (iflag=direct), so the card itself is checked; macOS rdisk is uncached
if [ "$os" = Darwin ]; then
  got=$(dd if="$raw" bs=$bs count=$blocks 2>/dev/null | head -c "$total" | shasum -a 1 | cut -d ' ' -f 1)
else
  got=$(dd if="$raw" bs=$bs count=$blocks iflag=direct 2>/dev/null | head -c "$total" | sha1sum | cut -d ' ' -f 1)
fi
[ "$got" = "$sha" ] || fail mismatch "sha1 $got"
say "verify $total $total"
say "ok $got"
eject
