#!/usr/bin/env bash
# Additional states captured in an independent emulator session.
back() { adb shell input keyevent KEYCODE_BACK; sleep 0.5; }
search_term() {
  tap "$1"
  sleep 0.9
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
pause_video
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
tap 'Hesabım'
page 'Hesabim' 'Yayın hattı'
tap 'Test bilgisi'
sleep 0.8
capture 'Hesap-Test-Bilgisi'
back
tap 'Çıkış yap'
sleep 0.8
capture 'Hesap-Cikis-Onay'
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
page 'Genel-Arama-Sonuclar' 'Orman Günlüğü'
tap 'Filmler'
search_term 'Filmlerde ara' 'Sincap' 'Film-Arama-Kelime'
page 'Film-Arama-Sonucu' 'Sincapların Planı'
tap 'Diziler'
search_term 'Dizilerde ara' 'Orman' 'Dizi-Arama'
page 'Dizi-Arama-Sonucu' '1 sonuç'
tap 'Favoriler'
search_term 'Favorilerde ara' 'Bunny' 'Favoriler-Arama'
page 'Favoriler-Arama-Sonucu' 'Big Buck Bunny'
tap 'Filmler'
search_term 'Filmlerde ara' 'Test123' 'Arama-Terimi'
sleep 0.9
capture 'Arama-Bos'
