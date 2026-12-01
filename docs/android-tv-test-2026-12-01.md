# Flixify Android TV doğrulaması

## Ürün ve teknik kararlar

- Mevcut Expo ve React Native TV uygulamasında kaldık. Görünür D-pad odağı, okunaklı kartlar ve içerikten geri döndüğünde önceki seçime ulaşma TV arayüzünün ana ölçütleri. Canlı TV, film ve dizi ayrı girişler olarak duruyor. [Android TV kalite ölçütleri](https://developer.android.com/develop/adaptive-apps/quality-guidelines/tv-app-quality) · [TV için Compose](https://developer.android.com/training/tv/playback/compose) · [Apple tvOS odağı](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection/) · [Netflix TV menüsü](https://help.netflix.com/tr/node/321880164349028) · [TV+ içerik kapsamı](https://tvplus.com.tr/tv-plus-nedir)
- QR kodu telefonda açık cihaz onayına gidiyor. E-posta kodlu kumanda girişi ikinci yol olarak duruyor. Canlı API denemesinde eşleştirme 180 saniyelikti, hatalı cihaz kanıtı HTTP 404 aldı ve iptal edilen isteğe oturum verilmedi. [Android TV’de cihazlar arası giriş](https://developer.android.com/identity/form-factors)
- Sunucu Android TV ve macOS için aynı kişisel hat seçim kuralını uyguluyor. Hat bulunmadığında Android TV erişimi kapanıyor. Katalog isteğini TV doğrudan izinli sağlayıcıya yapıyor. Android ağ yapılandırması açık HTTP istisnasını sağlayıcı alan adıyla, oynatıcı giriş doğrulaması alan adı ve portla sınırlandırıyor. [Android ağ güvenliği yapılandırması](https://developer.android.com/privacy-and-security/security-config)
- LibVLC mevcut HTTP akışlarına ve Flixify’ın Mac yaklaşımına uyuyor. Aday, ilk görüntü gelmediğinde bir yazılımsal çözme denemesi yapıyor. Canlı yayın toparlanması sınırlı ve kullanıcı duraklatırsa bekliyor. İlk kareyi LibVLC’nin ekrana verilen kare istatistiğinden ölçüyoruz. Media3, gösterilen ilk kare geri çağrısı ve oynatma analitiği için karşılaştırma ölçütü. [VideoLAN LibVLC](https://www.videolan.org/vlc/libvlc.html) · [Media3 biçimleri](https://developer.android.com/media/media3/exoplayer/supported-formats) · [Media3 kare ölçümü](https://developer.android.com/reference/androidx/media3/exoplayer/analytics/AnalyticsListener)

## Açılış karşılaştırması

Her hücre ilgili imzalı APK’nın aynı işte bir kez soğuk başlatılmasıyla ölçüldü. Süre, başlatma komutundan giriş ekranındaki kumanda girişinin görünmesine kadar. Emülatörün arayüz tarama süresi ölçüme dahil.

| Mimari ve açılış yolu | Sitedeki 2.0.4 (20005) | 2.0.5 (20006) adayı |
|---|---:|---:|
| ARM32 · Android başlatıcı | 6.942 ms | 5.013 ms |
| ARM32 · TV başlatıcı | 5.611 ms | 4.761 ms |
| ARM64 · Android başlatıcı | 10.430 ms | 7.359 ms |
| ARM64 · TV başlatıcı | 8.894 ms | 5.302 ms |

- Yayındaki 2.0.4 SHA-256 değeri `04f229a653ecb54a8e1300834fb9740088ec66ec29cdd1387b4ef53408a0dc19`.
- 2.0.5 aday SHA-256 değeri `2b9401f70c36229d9434ece65e1905bab34833f62d4332ca420c44e969151672`. Google TV emülatöründe iki açılışı da geçti. Kumanda kontrolü zaman aşımı nedeniyle bu adayın oynatma probu başlamadı. [2.0.5 doğrulama kayıtları](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46609135162)
- 2.0.6 (20007) adayının SHA-256 değeri `4b899fc743fa879fab9c1333a4428f5b9a6f7d968eab9ed01cd76f0685355319`. Her iki ARM mimarisinde giriş ekranı açıldı. Google TV emülatöründe TV başlatıcısından giriş ekranına 3.594 ms’de ulaşıldı ve QR kodu göründü. [2.0.6 doğrulama kayıtları](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46611587957)

| Mimari ve açılış yolu | 2.0.4 (20005) | 2.0.6 (20007) |
|---|---:|---:|
| ARM32 · Android başlatıcı | 6.354 ms | 4.668 ms |
| ARM32 · TV başlatıcı | 3.721 ms | 4.550 ms |
| ARM64 · Android başlatıcı | 6.770 ms | 7.546 ms |
| ARM64 · TV başlatıcı | 7.079 ms | 7.665 ms |

Tekil koşuların süreleri değişti. 2.0.6 için genel açılış hızlanması sonucu çıkarılamıyor.

| Mimari ve açılış yolu | 2.0.4 (20005) | 2.0.7 (20008) |
|---|---:|---:|
| ARM32 · Android başlatıcı | 6.628 ms | 4.624 ms |
| ARM32 · TV başlatıcı | 5.221 ms | 4.447 ms |
| ARM64 · Android başlatıcı | 13.216 ms | 5.971 ms |
| ARM64 · TV başlatıcı | 9.574 ms | 4.612 ms |

## Oynatma ve kumanda

- 2.0.6 denemesinde kumandayla e-posta girişinin açılması, film ve bölümün video yüzeyindeki görüntüsü ve başlamış canlı yayının toparlanması doğrulanamadı. LibVLC’nin ilk kare olayı sentetik filmde 534 ms, bölümde 430 ms olarak kaydedildi. Duraklatma kontrolü geçti ve sunucu tekrar akış isteği almadı. [2.0.6 doğrulama kayıtları](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46611587957)
- 2.0.7 (20008) ilk açılıştaki kod çözücü değişimini canlı yayın toparlanmasından ayırıyor. Yeni test kumanda düğmesinin odağını kontrol ediyor, oynayan video yüzeyini doğrudan okuyor ve canlı HTTP akışını ilk görüntüden sonra durduruyor. [2.0.7 doğrulama kayıtları](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46614762691) · [Android PixelCopy](https://developer.android.com/reference/android/view/PixelCopy)
- 2.0.7 aday dosyası `Flixify-Expo-TV-2.0.7-Test.apk`, 92.710.285 bayt. APK SHA-256 değeri `7bae1834642067357770a2523163718c6a71b80495103d88aab131dd4bf83c1d`. İmza sertifikası SHA-256 değeri `d181420cc55b5a7dbdef8af846043e2d7acf362585b2ef5159d1b1ce8bbccc5b`. Android ve TV başlatıcı girişleri, ARM32, ARM64 ve x86_64 kitaplıkları, APK imzası ve arşiv hizalaması doğrulandı.
- Google TV emülatöründe 2.0.7’nin TV başlatıcısından giriş ekranına 3.672 ms’de ulaşıldı. İlk iki kumanda denemesi 320×640 ekran profiliyle çalıştı. Düğme kırpıldı ve ikinci denemede Android’in sistem arayüzü çöktü. 1920×1080 televizyon profilinde aynı APK’nın SHA-256 değeri kontrol edildi. Kumandanın OK tuşuyla QR ekranından e-posta girişine geçiş ve Geri tuşuyla QR ekranına dönüş geçti. [İlk kontrol](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46614762691/job/142528834529) · [Hata kaydı](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46617213406) · [1080p kumanda kontrolü](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46617951582)

### Google TV’de sentetik HTTP testleri

Süreler 320×640 Google TV emülatöründe oynatıcıya açma çağrısından ilk kareye, toparlanmada da son görüntüden dönen ilk kareye kadar ölçüldü. Her ilk görüntü `SurfaceView` üzerinden doğrulandı. Film ve bölümde duraklatma ve devam etme, canlı yayında duraklatıldıktan sonra yeni akış isteğinin engellenmesi geçti.

| 2.0.7 (20008) testi | Süre |
|---|---:|
| Film · İlk kare | 683 ms |
| Dizi bölümü · İlk kare | 632 ms |
| Canlı yayın · İlk kare | 13.646 ms |
| Kanal geçişi · İlk kare | 1.978 ms |
| Kesilen canlı yayın · Görüntünün dönmesi | 9.606 ms |

## Hesap, katalog ve fiziksel TV

Kullanıcı Philips’te **2.0.4 (20005)** paketinin açıldığını ve içeriklerin oynadığını doğruladı. İlk görüntünün geciktiğini, oynatıcı simgelerinin ve Hesabım sekmesinin eksik olduğunu bildirdi. Philips denemesinde ilk kare süresi, içerik türü ve TV model kodu kaydedilmedi. Üst tablolardaki açılış süreleri emülatörden alındı. [Philips model kodunu bulma](https://tv-sound-monitors.philips.com/s/article/How-to-find-the-product-number-model-number-of-a-Philips-TV-1683021681644?language=tr)

Kişisel hattın hesap eşleşmesi, erişim sınırı ve eski kaynağa dönüşün engellenmesi test verileriyle doğrulandı. macOS’taki 156 kanal sıra değeri ve gezinme sesi dosyasının SHA-256 değeri TV uygulamasındaki karşılıklarıyla eşleşiyor.

## 2.0.8 (20009) adayındaki değişiklikler

- Oynatma, duraklatma, on saniye geri veya ileri sarma, kanal değiştirme ve kapatma düğmeleri simgeli. Film ve bölüm ilerleme çubuğu LibVLC’nin süre ve izleme konumundan besleniyor.
- Hesabım, oturumun ait olduğu hesabın paket durumunu, bitişini ve yayın hattı durumunu gösteriyor. Uygulama sürümü ve cihaz modeli de bu ekranda. Test bilgisi ilk kareyi ve donmadan toparlanmayı cihazda saklıyor.
- Canlı yayında donanım kod çözücüsünü değiştirmek için video parçasının tanınması bekleniyor. Bir açma denemesi en fazla 12 saniye sürüyor. Sunucu yanıtı gecikirken altıncı saniyede bağlantının gereksiz yere kesilmesi önleniyor. [İmzalı APK ve oynatma kontrolü](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46718197049) · [1080p arayüz kontrolü](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46718481597)

2.0.8 (20009) SHA-256 değeri `82bd2c850cbcc381cdd16ed283d648f9b7a36d99b0c7cdaa6eaf9d2b95cf8e74`. Google TV 1080p probunda QR ekranı, D-pad ile e-posta girişine geçiş ve geri dönüş, film ve bölümde duraklatma ve ilerleme çubuğuna yansıyan ileri sarma, canlı yayında toparlanma ve duraklatma testleri geçti. Gecikmeli HTTP denemesinde sunucu ilk yanıtı yedi saniye bekletti ve oynatıcı tek bağlantı isteği kullandı. [20009 oynatma kaydı](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46718197049/job/142896028966)

20009 imzalı APK, ARM32 ve ARM64 emülatörlerinde açıldı. TV başlatıcısından giriş ekranına tek koşuda sırasıyla 5.665 ms ve 5.921 ms ölçüldü. Aynı koşulardaki 20005 ölçümleri 4.255 ms ve 8.914 ms idi. [ARM32](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46718197049/job/142904012631) · [ARM64](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46718197049/job/142904012628)

| 2.0.8 (20009) sentetik test | Süre |
|---|---:|
| Film · İlk kare | 467 ms |
| Dizi bölümü · İlk kare | 536 ms |
| Kanal geçişi · İlk kare | 339 ms |
| İlk HTTP yanıtı 7 saniye geciken canlı yayın · İlk kare | 7.469 ms |
| Verisi aralıklı iletilen ilk canlı yayın · İlk kare | 15.045 ms |
| Kesilen canlı yayın · Görüntünün dönmesi | 9.604 ms |

Hesabım sekmesinin 1080p arayüz kontrolünde test paketi ve sürüm bilgisi görüntülendi. Oynatıcı açıldığında ilk görüntü bekleme metni kaldı ve test sunucusuna video isteği gitmedi. React Native 0.85 sürümünde kaldırılan yerleşim özelliği nedeniyle video alanı boyut alamadı. `2.0.9 (20010)` oynatıcıda desteklenen dolgu stilini kullanıyor. [Hesabım ekranı kaydı](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46718481597/job/142898509208) · [Video alanı hata kaydı](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46721165830/job/142906690318) · [React Native 0.85 sürüm notu](https://reactnative.dev/blog/2026/04/07/react-native-0.85)

## 2.0.9 (20010)

İmzalı APK’nın SHA-256 değeri `7a066112b2cf0c8184e487cba251e8084e42deb9d5556ecf731cb68cecaa7e25`. 1080p Google TV testinde QR, kumandayla giriş ve geri dönüş geçti. Film, dizi bölümü, kanal geçişi, kesilen yayının yeniden açılması, duraklatma ve ileri sarma doğrulandı. Ekran boyutu düzeltildikten sonra Expo ekranı film için HTTP isteğini gönderdi. [İmzalı APK’nın test kaydı](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46723424522/job/142914725044)

| 2.0.9 (20010) sentetik test | Süre |
|---|---:|
| Film · İlk kare | 680 ms |
| Dizi bölümü · İlk kare | 472 ms |
| Kanal geçişi · İlk kare | 628 ms |
| İlk HTTP yanıtı 7 saniye geciken canlı yayın · İlk kare | 7.420 ms |
| Verisi aralıklı iletilen ilk canlı yayın · İlk kare | 11.209 ms |
| Kesilen canlı yayın · Görüntünün dönmesi | 9.613 ms |

Bu süreler Google TV emülatöründen geldi. Fiziksel Philips’te ilk kare ölçümü bekliyor. Dragonfly katalog ve hesap sorgularını önbelleğe alabilir. Oynatma bağlantısını TV, sağlayıcıya doğrudan açıyor.

20010, ARM32 ve ARM64 emülatörlerinde Android ve TV başlatıcısından açıldı. TV başlatıcısındaki tekil ölçümler sırasıyla 4.883 ve 9.509 ms. [ARM32 kaydı](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46723424522/job/142925329631) · [ARM64 kaydı](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46723424522/job/142925330041)

2.0.9 (20010), Flixify’ın indirme sayfasında ayrı test kartında yayımlandı. Canlı siteden indirilen 92.735.309 baytın SHA-256 değeri imzalı adayla eşleşti. 2.0.4 (20005) de aynı sayfada ayrı karttan indirilebiliyor. [20010 test kartı](https://flixify.vip/indir#android-tv-expo-20010) · [Doğrudan APK](https://flixify.vip/downloads/flixify-expo-tv-2.0.9-20010.apk) · [20010 oynatıcı çekimi](https://github.com/Webintoshi/flixify-app-pro/actions/runs/46725644174)
