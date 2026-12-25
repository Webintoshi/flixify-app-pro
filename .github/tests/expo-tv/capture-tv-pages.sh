#!/usr/bin/env bash
set -euo pipefail
source .github/tests/expo-tv/setup-tv-fixture.sh

page() {
  wait_for "$2" "${3:-visible}"
  sleep 0.5
  capture "$1"
  echo "Captured $1"
}

wait_for 'Kumandayla giriş yap' focused
page 'Giris-QR' 'Eşleştirme kodu ABCD-EFGH'
press CENTER
page 'Giris-Eposta' 'E-posta adresi'
tap 'E-posta adresi'
adb shell input text 'tv-test@example.invalid'
adb shell input keyevent KEYCODE_BACK
tap 'Kod gönder'
page 'Giris-Dogrulama' '6 haneli kod'
tap '6 haneli kod'
adb shell input text '123456'
adb shell input keyevent KEYCODE_BACK
tap 'Giriş yap'
wait_for '2008 Filmler'
wait_for 'Ana Sayfa' focused
sleep 0.75
capture 'Ana-Sayfa'
if [ "${TV_CAPTURE_FILTERS:-false}" = true ]; then
  source .github/tests/expo-tv/capture-tv-filters.sh
  exit 0
fi
adb shell input dpad keyevent KEYCODE_DPAD_DOWN KEYCODE_DPAD_DOWN
wait_for 'Filmler' focused
press CENTER
page 'Filmler' '40 içerik'
tap 'Diziler'
page 'Diziler' '6 içerik'
tap 'Favoriler'
wait_for 'Big Buck Bunny' clickable
page 'Favoriler' 'Orman Günlüğü' clickable
tap 'Hesabım'
page 'Hesabim' 'Yayın hattı'
tap 'Canlı TV'
page 'Canli-TV' 'TRT 1' clickable

# Extra browsing screenshots, starting on Live TV after closing the player.
# Optional dialogs vary by device. A missing one should not discard other photos.
nav_xy() {
  local attempt xy
  for attempt in 1 2; do
    if dump && xy=$(node_for "$1" clickable); then printf '%s\n' "$xy"; return 0; fi
  done
  printf 'Optional TV control unavailable: %s\n' "$1" >&2
  return 1
}
nav_tap() {
  local xy x y
  xy=$(nav_xy "$1") || return 1
  read -r x y <<<"$xy"
  adb shell input touchscreen tap "$x" "$y" || return 1
  sleep 0.45
}
nav_back() { adb shell input keyevent KEYCODE_BACK; sleep 0.45; }
nav_photo() {
  if dump && node_for "$1" >/dev/null; then capture "$2"; return 0; fi
  printf 'Optional TV view unavailable: %s\n' "$1" >&2
  return 1
}
nav_dialog() {
  if nav_tap "$1"; then
    nav_photo "$2" "$3" || true
    case "$1" in
      'Test bilgisi') nav_tap 'OK' || press CENTER ;;
      'Çıkış yap') nav_tap 'Vazgeç' ;;
      *) nav_back ;;
    esac
  fi
}
nav_entry() {
  if nav_tap "$1"; then
    sleep 0.55
    capture "$2-Klavye"
    # The TV input method may consume Back before the dialog sees it.
    if adb shell dumpsys input_method | grep -E 'mInputShown=true|mIsInputViewShown=true' >/dev/null; then
      nav_back
    fi
    if nav_photo 'Kapat' "$2"; then
      nav_tap 'Kapat' || nav_back
    fi
  fi
}
extra_tv_views() {
  local xy x y
  nav_dialog 'Ülkeler' 'Tüm ülkeler' 'Canli-Ulkeler'
  if xy=$(nav_xy 'TRT 1'); then
    read -r x y <<<"$xy"
    adb shell input touchscreen swipe "$x" "$y" "$x" "$y" 900
    sleep 0.5
    if nav_photo 'İncele' 'Canli-Secenekler'; then
      if nav_tap 'İncele'; then nav_photo 'Geri' 'Canli-Detay'; fi
    fi
    nav_back
  fi
  for section in Haber Spor Çocuk Belgesel 7/24 Ulusal; do
    if nav_tap "$section"; then sleep 0.4; capture "Canli-${section//\//-}"; fi
  done
  nav_entry 'Bu kategoride kanal ara' 'Canli-Arama'
  if nav_tap 'Filmler'; then
    nav_dialog 'Kategoriler' 'Kategori ara' 'Film-Kategoriler'
    if nav_tap 'Big Buck Bunny seçenekleri'; then
      nav_photo 'İncele' 'Film-Secenekler'
      if nav_tap 'İncele'; then nav_photo 'Geri' 'Film-Detay'; fi
      nav_back
    fi
    nav_entry 'Sayfaya git' 'Film-Sayfaya-Git'
    if nav_tap 'Sonraki'; then nav_photo 'Sayfa 2 / 2' 'Film-Ikinci-Sayfa'; fi
  fi
  if nav_tap 'Diziler'; then
    nav_dialog 'Kategoriler' 'Kategori ara' 'Dizi-Kategoriler'
    nav_entry 'Dizilerde ara' 'Dizi-Arama'
    nav_dialog 'Orman Günlüğü seçenekleri' 'Bölümler' 'Dizi-Secenekler'
  fi
  if nav_tap 'Favoriler'; then nav_entry 'Favorilerde ara' 'Favoriler-Arama'; fi
  if nav_tap 'Ana Sayfa'; then
    if nav_tap 'Sonraki öne çıkan'; then sleep 0.4; capture 'Ana-Sayfa-One-Cikan'; fi
    nav_dialog 'Kategoriler' 'Kategori ara' 'Ana-Sayfa-Kategoriler'
    nav_entry 'Ara' 'Genel-Arama'
    if nav_tap 'Ara'; then
      sleep 0.6
      adb shell input text 'Orman'
      sleep 0.35
      nav_back
      if dump && node_for 'Kapat' >/dev/null; then
        if nav_tap 'Ara'; then sleep 0.6; capture 'Genel-Arama-Sonuclar'; fi
      fi
    fi
  fi
  if nav_tap 'Hesabım'; then
    nav_photo 'Paket bilgisini yenile' 'Hesap-Paket'
    nav_dialog 'Test bilgisi' 'Bu cihazdaki süreler' 'Hesap-Test-Bilgisi'
    nav_dialog 'Çıkış yap' 'Oturumu kapat' 'Hesap-Cikis-Onay'
  fi
}
extra_tv_views || echo 'Finished optional screen capture pass.'

tap 'Canlı TV'
wait_for 'TRT 1' clickable
tap 'TRT 1'
wait_frame 'live' 0 9000
capture 'Canli-Oynatici'
sleep 0.7
tap 'Oynatıcı ayarları'
page 'Canli-Ayarlar' 'Görüntü boyutu'
adb shell input keyevent KEYCODE_BACK
sleep 0.45
adb shell input keyevent KEYCODE_BACK
wait_for 'TRT 1' focused
capture 'Canli-Odak'

tap 'Filmler'
wait_for '40 içerik'
tap 'Filmlerde ara'
sleep 0.7
capture 'Film-Arama'
adb shell input text 'Waldhase'
adb shell input keyevent KEYCODE_BACK
sleep 0.45
capture 'Film-Arama-Kelime'
tap 'Ara'
wait_for 'Big Buck Bunny' clickable
page 'Film-Arama-Sonucu' '1 sonuç'
before=$(start_count)
tap 'Big Buck Bunny'
wait_frame 'movie' "$before" 5500
sleep 1.8
capture 'Film-Oynatici'
pause_video
capture 'Film-Duraklatildi'
tap 'Tam ekran'
sleep 0.55
capture 'Film-Tam-Ekran'
press CENTER
wait_for 'Tam ekran' clickable
adb shell input keyevent KEYCODE_BACK
wait_for 'Big Buck Bunny'
tap 'Diziler'
wait_for '6 içerik'
tap 'Orman Günlüğü'
page 'Dizi-Liste' '1. Sezon · İlk Bölüm' focused
before=$(start_count)
press CENTER
wait_frame 'episode' "$before" 5500
sleep 1.7
capture 'Dizi-Oynatici'
pause_video
tap '10 saniye ileri sar'
sleep 0.6
capture 'Dizi-Duraklatildi'
tap 'Ses seviyesi'
tap 'Sesi azalt'
page 'Ses-Seviyesi' '%90'
adb shell input keyevent KEYCODE_BACK
tap 'Ses parçaları'
page 'Ses-Parcalari' 'Paneli kapat'
tap_track 'Alternatif|Türkçe|Turkish|Track 2|Parça 2'
tap 'Altyazılar'
page 'Altyazilar' 'Altyazı kapalı'
tap_track 'Deneme|Almanca|Deutsch|German|Track 1|Parça 1'
tap 'Oynatıcı ayarları'
page 'Oynatici-Ayarlari' 'Oynatma hızı'
adb shell input keyevent KEYCODE_BACK
tap 'Sezonlar ve bölümler'
page 'Dizi-Bolumler' '1. Sezon · İkinci Bölüm' clickable
adb shell input keyevent KEYCODE_BACK
sleep 0.5
adb shell input keyevent KEYCODE_BACK
wait_for '1. Sezon · İlk Bölüm' focused
adb shell input keyevent KEYCODE_BACK
tap 'Canlı TV'
wait_for 'TRT 1' clickable
