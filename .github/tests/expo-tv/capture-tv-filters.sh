#!/usr/bin/env bash
# Additional states captured in an independent emulator session.
back() { adb shell input keyevent KEYCODE_BACK; sleep 0.5; }
search_term() {
  tap "$1"
  sleep 0.9
  if [ "$1" = "Filmlerde ara" ]; then capture Film-Arama; fi
  adb shell input text "$2"
  back
  capture "$3"
  tap 'Ara'
}
press RIGHT
page 'Ana-Sayfa-Odak' 'Katalogda ara' focused
tap 'Canlı TV'
page 'Canli-Tum-Kanallar' 'Kanal D'
tap 'Ülkeler'
wait_for 'Tüm ülkeler' focused
press DOWN
wait_for 'Türkiye' focused
press DOWN
page 'Canli-Ulke-Secimi' 'Almanya' focused
press CENTER
page 'Canli-Almanya' 'ZDF'
tap 'Bu kategoride kanal ara'
sleep 1
capture 'Canli-Arama-Klavye'
adb shell input text 'ZDF'
back
capture 'Canli-Arama'
tap 'Ara'
page 'Canli-Arama-Sonucu' '1 sonuç'
tap 'Ülkeler'
tap 'Tüm ülkeler'
tap 'Filmler'
page 'Film-Ilk-Sayfa' 'Sayfa 1 / 2'
tap 'Big Buck Bunny seçenekleri'
page 'Film-Secenekler' 'İncele'
tap 'İncele'
page 'Film-Detay' 'Geri'
back
tap 'Diziler'
page 'Dizi-Arsivi' 'Orman Günlüğü'
tap 'Orman Günlüğü'
page 'Dizi-Liste' '1. Sezon · İlk Bölüm' focused
before=$(start_count)
press CENTER
wait_frame 'episode' "$before" 5500
sleep 1.25
capture 'Dizi-Oynatici'
pause_video
capture 'Dizi-Duraklatildi'
tap '10 saniye ileri sar'
sleep 0.8
capture 'Dizi-Ileri'
tap 'Ses seviyesi'
page 'Ses-Seviyesi' 'Sesi azalt' clickable
back
tap 'Ses parçaları'
page 'Ses-Parcalari' 'Paneli kapat'
back
tap 'Altyazılar'
page 'Altyazilar' 'Altyazı kapalı'
back
tap 'Oynatıcı ayarları'
page 'Oynatici-Ayarlari' 'Oynatma hızı'
back
tap 'Sezonlar ve bölümler'
page 'Dizi-Bolumler' '1. Sezon · İkinci Bölüm' clickable
back
back
wait_for '1. Sezon · İlk Bölüm' focused
back
tap 'Favoriler'
page 'Favoriler' 'Big Buck Bunny' clickable
tap 'Canlı TV'
wait_for 'TRT 1' clickable
before=$(start_count)
tap 'TRT 1'
wait_frame 'live' "$before" 9000
sleep 1
capture 'Canli-Oynatici'
tap 'Oynatıcı ayarları'
page 'Canli-Ayarlar' 'Görüntü boyutu'
back
back
wait_for 'TRT 1' focused
capture 'Canli-Odak'
tap 'Filmler'
wait_for 'Big Buck Bunny' clickable
before=$(start_count)
tap 'Big Buck Bunny'
wait_frame 'movie' "$before" 5500
sleep 1.6
capture 'Film-Oynatici'
pause_video
capture 'Film-Duraklatildi'
tap 'Tam ekran'
sleep 0.6
capture 'Film-Tam-Ekran'
press CENTER
wait_for 'Tam ekran' clickable
back
tap 'Ana Sayfa'
tap 'Kategoriler'
page 'Ana-Sayfa-Kategoriler' 'Kategori ara'
tap 'Kategori ara'
adb shell input text 'Aile'
back
page 'Kategori-Arama' 'Aile'
tap 'Aile'
page 'Kategori-Sonuc' 'Orman ve Aile'
tap 'Ana Sayfa'
wait_for '2008 Filmler'
search_term 'Katalogda ara' 'Orman' 'Genel-Arama'
sleep 1
capture 'Genel-Arama-Sonuclar'
tap 'Filmler'
search_term 'Filmlerde ara' 'Sincap' 'Film-Arama-Kelime'
page 'Film-Arama-Sonucu' 'Sincapların Planı'
tap 'Diziler'
search_term 'Dizilerde ara' 'Orman' 'Dizi-Arama'
page 'Dizi-Arama-Sonucu' 'Orman Günlüğü' clickable
tap 'Favoriler'
search_term 'Favorilerde ara' 'Bunny' 'Favoriler-Arama'
page 'Favoriler-Arama-Sonucu' 'Big Buck Bunny'
tap 'Filmler'
search_term 'Filmlerde ara' 'Test123' 'Arama-Terimi'
sleep 0.9
capture 'Arama-Bos'

tap 'Hesabım'
page 'Hesabim' 'Yayın hattı'
tap 'Test bilgisi'
sleep 0.8
page 'Hesap-Test-Bilgisi' 'OK' clickable
tap 'OK'
sleep 0.45
tap 'Çıkış yap'
page 'Hesap-Cikis-Onay' 'VAZGEÇ' clickable
tap 'VAZGEÇ'
sleep 0.45
