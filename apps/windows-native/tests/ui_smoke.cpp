#include <QGuiApplication>
#include <QDesktopServices>
#include <QQmlApplicationEngine>
#include <QQmlComponent>
#include <QQmlNetworkAccessManagerFactory>
#include <QQuickWindow>
#include <QQuickItem>
#include <QScreen>
#include <QTcpServer>
#include <QTcpSocket>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QTemporaryDir>
#include <QJsonDocument>
#include <QJsonObject>
#include <QJsonArray>
#include <QUrlQuery>
#include <QFile>
#include <QDir>
#include <QElapsedTimer>
#include <QTimer>
#include <QTest>
#include <QDateTime>
#include <QFileInfo>
#include <QSysInfo>
#include <QSet>
#include <QStyleHints>
#include <QSignalSpy>
#include <QProcess>
#include <cstring>
#include <cstdlib>
#ifdef Q_OS_WIN
#include <windows.h>
#endif
#include <functional>
#include "repository.h"
#include "player.h"
#include "app_bridge.h"
#include "analytics.h"
#include "device_login_fixture.h"

class BrowserLoginRecorder final : public QObject {
    Q_OBJECT
public:
    QUrl url;
public slots:
    void record(const QUrl &value) { url = value; }
};

namespace {
QStringList qmlErrors;
void logMessage(QtMsgType type, const QMessageLogContext &, const QString &message) {
    if (message.contains("qrc:/qml/") || message.contains("QQmlApplicationEngine failed")) qmlErrors.append(message);
    fprintf(stderr, "%s\n", qPrintable(message));
    if (type == QtFatalMsg) abort();
}
bool until(const std::function<bool()> &condition, int timeout = 15000) {
    QElapsedTimer clock; clock.start();
    while (!condition() && clock.elapsed() < timeout) QTest::qWait(20);
    return condition();
}

class ArtworkReply final : public QNetworkReply {
    QByteArray data_;
    qint64 offset_ = 0;
public:
    ArtworkReply(const QNetworkRequest &request, QString path, QObject *parent) : QNetworkReply(parent) {
        setRequest(request); setUrl(request.url()); setOperation(QNetworkAccessManager::GetOperation);
        QFile file(path);
        if (!path.isEmpty() && file.open(QIODevice::ReadOnly)) data_ = file.readAll();
        setHeader(QNetworkRequest::ContentTypeHeader, "image/jpeg");
        setHeader(QNetworkRequest::ContentLengthHeader, data_.size());
        if (data_.isEmpty()) setError(QNetworkReply::ContentNotFoundError, "Fixture artwork unavailable");
        open(QIODevice::ReadOnly | QIODevice::Unbuffered);
        QTimer::singleShot(0, this, [this] { setFinished(true); emit metaDataChanged(); if (!data_.isEmpty()) emit readyRead(); emit finished(); });
    }
    void abort() override {}
    qint64 bytesAvailable() const override { return data_.size() - offset_ + QNetworkReply::bytesAvailable(); }
protected:
    qint64 readData(char *destination, qint64 maximum) override {
        const auto count = qMin(maximum, qint64(data_.size()) - offset_);
        if (count <= 0) return -1;
        memcpy(destination, data_.constData() + offset_, size_t(count)); offset_ += count; return count;
    }
};
class ArtworkManager final : public QNetworkAccessManager {
    QString directory_;
public:
    ArtworkManager(QString directory, QObject *parent) : QNetworkAccessManager(parent), directory_(std::move(directory)) {}
protected:
    QNetworkReply *createRequest(Operation operation, const QNetworkRequest &request, QIODevice *body) override {
        const auto url = request.url();
        if (url.scheme() == "qrc" || url.scheme() == "file" || url.scheme() == "data")
            return QNetworkAccessManager::createRequest(operation, request, body);
        static const QSet<QString> names{"movie-0.jpg","movie-1.jpg","movie-2.jpg","series.jpg","series-boroughs.jpg","series-mahsun.jpg"};
        const auto name = QFileInfo(url.path()).fileName();
        return new ArtworkReply(request, url.host() == "fixture.invalid" && names.contains(name) ? QDir(directory_).filePath(name) : QString(), this);
    }
};
class ArtworkFactory final : public QQmlNetworkAccessManagerFactory {
    QString directory_;
public:
    explicit ArtworkFactory(QString directory) : directory_(std::move(directory)) {}
    QNetworkAccessManager *create(QObject *parent) override { return new ArtworkManager(directory_, parent); }
};

class FixtureServer final : public QTcpServer {
    bool welcomePending_ = true;
    QJsonObject welcome() const {
        QJsonArray offers;
        for(int users: {1,2})offers.append(QJsonObject{{"id","welcome-monthly-50-v1"},{"users",users},{"currency","try"},{"durationMonths",1},{"amountMinor",users==1?12500:19950},{"regularAmountMinor",users==1?25000:39900},{"packageSlug",users==1?"1-ay":"1-ay-2-kullanici"}});
        return {{"campaign","welcome-monthly-50-v1"},{"eligible",true},{"state",welcomePending_?"pending":"dismissed"},{"offers",offers},{"catalogue",QJsonObject{{"movies",60},{"live",12},{"series",3}}}};
    }
    void respond(QTcpSocket *socket, const QByteArray &request) {
        const auto target = QString::fromLatin1(request.split(' ').value(1));
        const auto url = QUrl("http://fixture.invalid" + target);
        paths.insert(url.path());
        QJsonValue value;
        const auto expiryText = QDateTime::fromMSecsSinceEpoch(expiry, Qt::UTC).toString(Qt::ISODateWithMs);
        if (url.path() == "/analytics/config") value=QJsonObject{{"schema",1},{"consentVersion",1},{"windows",QJsonObject{{"enabled",true},{"measurementId","G-FIXTURE1"}}}};
        else if (url.path() == "/auth/refresh") value = DeviceLoginFixture::session("fixture-account");
        else if (url.path().startsWith("/auth/email/") && request.startsWith("POST ")) {
            const auto body = QJsonDocument::fromJson(request.mid(request.indexOf("\r\n\r\n") + 4)).object();
            const bool windowsLogin = body["email"].toString() == "preview@example.test" &&
                                      body["deviceName"].toString() == "Flixify Windows";
            if (url.path() == "/auth/email/password-login" && windowsLogin && body["password"].toString() == " fixture password ")
                value = DeviceLoginFixture::session("fixture-account");
            else if (url.path() == "/auth/email/request" && windowsLogin && body["platform"].toString() == "windows" &&
                     body["intent"].toString() == "login")
                value = DeviceLoginFixture::emailChallenge();
            else if (url.path() == "/auth/email/verify" && body["code"].toString() == "012345" &&
                     body["challengeId"] == DeviceLoginFixture::emailChallenge().value("challengeId") &&
                     body["challengeSecret"] == DeviceLoginFixture::emailChallenge().value("challengeSecret"))
                value = DeviceLoginFixture::session("fixture-account");
            else value = QJsonObject{};
        }
        else if (url.path() == "/auth/device/start") value = DeviceLoginFixture::challenge();
        else if (url.path() == "/auth/device/token") {
            value = deviceApproved ? DeviceLoginFixture::authorized(DeviceLoginFixture::session("fixture-account"))
                                   : QJsonObject{{"status","pending"},{"intervalSeconds",2}};
        } else if (url.path() == "/auth/device/ack") value = QJsonObject{{"status","complete"}};
        else if (url.path() == "/me") { ++accountRequests;value = QJsonObject{{"user",QJsonObject{{"id","fixture-account"},{"codeSuffix","TEST"},{"status","active"},{"hasAssignedLink",accessActive},{"hasActiveSubscription",accessActive},{"activePackage",QJsonObject{{"title",trialActive?QString::fromUtf8("3 Saat Deneme"):QString::fromUtf8("Yerel doğrulama paketi")},{"endsAt",expiryText}}}}},{"trialCountdown",QJsonObject{{"status",trialActive?"active":"none"},{"serverNow",QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs)},{"endsAt",trialActive?QJsonValue(QDateTime::fromMSecsSinceEpoch(trialEnd,Qt::UTC).toString(Qt::ISODateWithMs)):QJsonValue(QJsonValue::Null)}}}}; }
        else if (url.path() == "/me/provider-session") value = QJsonObject{{"accountId","fixture-account"},{"sourceVersion","fixture-v1"},{"providerOrigin",base().toString()},{"username","fixture-user"},{"password","fixture-secret"},{"expiresAt",expiryText},{"moviePolicy","general-audience-only"}};
        else if (url.path() == "/me/welcome-offer") value = welcome();
        else if (url.path() == "/me/welcome-offer/choice") { welcomePending_=false;value=welcome(); }
        else if (url.path() == "/me/personal-library") value = QJsonObject{{"favorites",QJsonArray{}},{"watched",QJsonArray{}}};
        else if (url.path().startsWith("/me/personal-library/")) value = QJsonObject{{"ok",true}};
        else if (url.path() == "/player_api.php") {
            const auto action = QUrlQuery(url).queryItemValue("action");
            actions.insert(action);
            if (action.endsWith("categories")) value = QJsonArray{QJsonObject{{"category_id","1"},{"category_name","TR | Aksiyon (Yabancı)"}},QJsonObject{{"category_id","2"},{"category_name","TR | Fantastik (Yabancı)"}}};
            else if (action == "get_vod_streams") {
                QJsonArray movies;
                const QStringList titles{"Fısıltı Adam (2026)","Telaşlı Baba (2026)","Örümcek-Adam: Yepyeni Bir Gün (2026)","Avengers: Endgame (2019)","Harry Potter ve Felsefe Taşı (2001)","Iron Man (2008)"};
                for (int index=0; index<60; ++index) movies.append(QJsonObject{{"stream_id",100+index},{"name",index<titles.size()?titles[index]:QString("Arşiv doğrulaması %1 (2025)").arg(index)},{"category_id",index==4?"2":"1"},{"container_extension","mp4"},{"stream_icon",QString("https://fixture.invalid/movie-%1.jpg").arg(index<2 ? 1-index : index%3)},{"plot","Yerel arayüz doğrulaması için mevcut test kataloğu kaydı."}});
                value = movies;
            } else if (action == "get_series") value = QJsonArray{
                QJsonObject{{"series_id","201"},{"name","Şebeke (2023)"},{"category_id","1"},{"cover","https://fixture.invalid/series.jpg"},{"plot","Sezon ve bölüm seçimi için yerel doğrulama kaydı."}},
                QJsonObject{{"series_id","202"},{"name","The Boroughs (2026)"},{"category_id","2"},{"cover","https://fixture.invalid/series-boroughs.jpg"}},
                QJsonObject{{"series_id","203"},{"name","Mahsun J (2026)"},{"category_id","1"},{"cover","https://fixture.invalid/series-mahsun.jpg"}}};
            else if (action == "get_live_streams") {
                QJsonArray channels; const QStringList names{"TRT 1 FHD","Kanal D FHD","ATV FHD","Show TV FHD","Star TV FHD","NOW FHD","TV8 FHD","TRT Haber FHD","TRT Spor FHD","S Sport FHD","TLC FHD","TRT Belgesel FHD"};
                for (int index=0;index<names.size();++index) channels.append(QJsonObject{{"stream_id",300+index},{"name",names[index]},{"category_id","1"}});
                value = channels;
            } else if (action == "get_series_info") {
                QJsonObject episodes;
                for (int season=1;season<=2;++season) { QJsonArray rows; for (int number=1;number<=3;++number) rows.append(QJsonObject{{"id",2000+season*10+number},{"season",season},{"episode_num",number},{"title",QString("Şebeke · %1. Bölüm").arg(number)},{"container_extension","mp4"}}); episodes[QString::number(season)] = rows; }
                value = QJsonObject{{"episodes",episodes}};
            } else if (action == "get_short_epg") value = QJsonObject{{"epg_listings",QJsonArray{QJsonObject{{"title",QString::fromLatin1(QByteArray("Yerel test yayını").toBase64())},{"start_timestamp",QString::number(QDateTime::currentSecsSinceEpoch()-300)},{"stop_timestamp",QString::number(QDateTime::currentSecsSinceEpoch()+3300)}}}}};
            else value = QJsonArray{};
        } else value = QJsonObject{};
        const auto bytes = value.isArray() ? QJsonDocument(value.toArray()).toJson(QJsonDocument::Compact) : QJsonDocument(value.toObject()).toJson(QJsonDocument::Compact);
        socket->write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: " + QByteArray::number(bytes.size()) + "\r\n\r\n" + bytes);
        socket->disconnectFromHost();
    }
public:
    bool accessActive = true;
    bool deviceApproved = false;
    int accountRequests = 0;
    bool trialActive = false;
    qint64 trialEnd = QDateTime::currentMSecsSinceEpoch() + 10800000;
    qint64 expiry = QDateTime::currentMSecsSinceEpoch()+3600000;
    QSet<QString> paths, actions;
    FixtureServer() {
        listen(QHostAddress::LocalHost);
        connect(this,&QTcpServer::newConnection,this,[this] {
            while (hasPendingConnections()) {
                auto socket=nextPendingConnection();
                connect(socket,&QTcpSocket::disconnected,socket,&QObject::deleteLater);
                connect(socket,&QTcpSocket::readyRead,socket,[this,socket] {
                    auto data=socket->property("buffer").toByteArray()+socket->readAll();
                    if (data.size()>1024*1024) { socket->abort(); return; }
                    socket->setProperty("buffer",data);
                    const int end=data.indexOf("\r\n\r\n"); if(end<0) return;
                    int length=0; for(const auto &header:data.left(end).split('\n')) if(header.toLower().startsWith("content-length:")) length=header.mid(15).trimmed().toInt();
                    if(length<0 || length>1024*1024) { socket->abort(); return; }
                    if(data.size()<end+4+length || socket->property("answered").toBool()) return;
                    socket->setProperty("answered",true); respond(socket,data);
                });
            }
        });
    }
    QUrl base() const { return QUrl(QString("http://127.0.0.1:%1").arg(serverPort())); }
};

bool capture(QQuickWindow *window, const QString &path) {
    if (!window || !window->isVisible()) return false;
    window->raise(); window->requestActivate(); window->update(); QTest::qWait(450);
    QImage image;
#ifdef Q_OS_WIN
    image = window->screen()->grabWindow(0,window->x(),window->y(),window->width(),window->height()).toImage();
#else
    image = window->grabWindow();
#endif
    return !image.isNull() && image.width() >= 900 && image.height() >= 620 && image.save(path);
}
QQuickItem *visual(QQuickItem *parent,const QString &name) {
    if(parent->objectName()==name)return parent;
    for(auto child:parent->childItems())if(auto match=visual(child,name))return match;
    return nullptr;
}
bool click(QQuickWindow *window, const QString &objectName) {
    auto item=visual(window->contentItem(),objectName);
    if(!item||!item->isVisible()||!item->isEnabled())return false;
    window->requestActivate();QTest::qWait(50);
    const auto position=item->mapToScene(QPointF(item->width()/2,item->height()/2)).toPoint();
    QTest::mouseClick(window,Qt::LeftButton,Qt::NoModifier,position);QTest::qWait(30);return true;
}
bool search(QQuickWindow *window, const QString &query) {
    auto input=visual(window->contentItem(),"catalogSearch");if(!input)return false;
    input->setProperty("text",query);input->forceActiveFocus();QTest::keyClick(window,Qt::Key_Return);return true;
}
QString visibleSeriesButton(QQuickItem *parent,const QRectF &bounds) {
    const auto point=parent->mapToScene(QPointF(parent->width()/2,parent->height()/2));
    if(parent->objectName().startsWith("inspect-series-")&&parent->isVisible()&&bounds.contains(point))return parent->objectName();
    for(auto child:parent->childItems()) { const auto match=visibleSeriesButton(child,bounds);if(!match.isEmpty())return match; }
    return {};
}
bool homeAtTop(QQuickWindow *window) {
    auto title=visual(window->contentItem(),"routeHeading"),hero=visual(window->contentItem(),"catalogHero"),page=visual(window->contentItem(),"browsePage");
    if(!title||!hero||!page||!title->isVisible()||!hero->isVisible()||page->property("pendingReset").toBool())return false;
    const auto titleY=title->mapToScene(QPointF()).y(),heroY=hero->mapToScene(QPointF()).y();
    return titleY>=20&&titleY<=100&&heroY>titleY&&heroY<270&&hero->height()>=242;
}
bool readableSelectIndicator(QQuickItem *parent) {
    if(parent->objectName()=="selectIndicator"&&parent->isVisible()&&parent->property("stroke").value<QColor>()==QColor("#b8b1b6"))return true;
    for(auto child:parent->childItems())if(readableSelectIndicator(child))return true;
    return false;
}
bool duplicatePointerCoordinatesIgnored(QQuickWindow *video) {
    QSignalSpy changes(video,SIGNAL(lastPointerPositionChanged()));
    for(int index=0;index<5;++index)QMetaObject::invokeMethod(video,"pointerMoved",Q_ARG(QVariant,-777.0),Q_ARG(QVariant,-777.0));
    if(changes.size()!=1)return false;
    QMetaObject::invokeMethod(video,"pointerMoved",Q_ARG(QVariant,-776.0),Q_ARG(QVariant,-777.0));
    return changes.size()==2;
}
int isolatedCloseProbe(QGuiApplication &app,const QString &output,const QString &media) {
    FixtureServer fixture;QTemporaryDir storage;RepositoryOptions options;options.apiBase=fixture.base();options.storageDirectory=storage.path();options.allowLoopbackForTests=true;
    DesktopRepository repository(options);DesktopPlayer player(nullptr,true);QQmlApplicationEngine engine;installDesktop(engine,repository,player);
    QJsonObject proof{{"isolatedStorage",storage.isValid()},{"loopbackFixture",fixture.isListening()},{"rootCloseAccepted",false},{"lastWindowClosed",false},{"aboutToQuit",false},{"timedOut",false},{"playbackMode",!media.isEmpty()},{"quitOnLastWindowClosed",app.quitOnLastWindowClosed()},{"stoppedPlaybackBeforeRootClose",app.arguments().contains("--close-probe-stopped")}};
    auto snapshot=[] { QJsonArray result;for(auto window:QGuiApplication::topLevelWindows())result.append(QJsonObject{{"name",window->objectName()},{"title",window->title()},{"visible",window->isVisible()},{"type",int(window->type())},{"transientParent",window->transientParent()?window->transientParent()->objectName():QString()}});return result; };
    auto save=[&] { proof["qmlErrors"]=QJsonArray::fromStringList(qmlErrors);QFile file(QDir(output).filePath("close-probe.json"));if(file.open(QIODevice::WriteOnly))file.write(QJsonDocument(proof).toJson()); };
    QObject::connect(&app,&QGuiApplication::lastWindowClosed,&app,[&]{proof["lastWindowClosed"]=true;save();});
    QObject::connect(&app,&QCoreApplication::aboutToQuit,&app,[&]{proof["aboutToQuit"]=true;player.close();proof["playerStopped"]=!player.active();proof["windowsAtQuit"]=snapshot();save();});
    engine.load(QUrl("qrc:/qml/Root.qml"));if(engine.rootObjects().isEmpty())return 71;
    auto root=qobject_cast<QQuickWindow*>(engine.rootObjects().first());repository.restore();
    QTimer::singleShot(250,&app,[&] {
        if(!media.isEmpty()) {
            const QString scope="close-probe:local";
            QVariantMap item{{"id","1"},{"kind","movie"},{"title","Isolated close verification"},{"scope",scope},{"extension","avi"}};
            player.open({{"item",item},{"url",QUrl::fromLocalFile(QFileInfo(media).absoluteFilePath()).toString()},{"expiresAt",QDateTime::currentMSecsSinceEpoch()+60000},{"scope",scope},{"resumeMs",0},{"next",QVariantMap{}}});
        }
    });
    if(app.arguments().contains("--close-probe-stopped"))QTimer::singleShot(800,&app,[&]{
        QWindow *video=nullptr;for(auto window:QGuiApplication::topLevelWindows())if(window->objectName()=="playerWindow")video=window;
        proof["videoCloseAccepted"]=video?video->close():true;proof["rootVisibleAfterVideoClose"]=root->isVisible();proof["playerStoppedAfterVideoClose"]=!player.active();
    });
    QTimer::singleShot(1200,&app,[&] { proof["windowsBeforeClose"]=snapshot();proof["playerActiveBeforeClose"]=player.active();proof["playingBeforeClose"]=player.playing();proof["videoFrameBeforeClose"]=player.hasVideoFrame();proof["rootCloseAccepted"]=root->close();proof["windowsAfterClose"]=snapshot();save(); });
    QTimer::singleShot(5000,&app,[&] { proof["timedOut"]=true;proof["windowsAtTimeout"]=snapshot();save();app.exit(72); });
    const int result=app.exec();proof["eventLoopExitCode"]=result;save();
    const bool videoReturn= !app.arguments().contains("--close-probe-stopped")||(!proof["videoCloseAccepted"].toBool()&&proof["rootVisibleAfterVideoClose"].toBool()&&proof["playerStoppedAfterVideoClose"].toBool());
    return !proof["timedOut"].toBool()&&proof["rootCloseAccepted"].toBool()&&proof["aboutToQuit"].toBool()&&proof["lastWindowClosed"].toBool()&&videoReturn&&qmlErrors.isEmpty()?0:73;
}
bool doubleClickOnlyChangesFullscreen(QQuickWindow *video,QQuickWindow *overlay,DesktopPlayer &player,QJsonObject &evidence) {
    auto pointer=overlay?visual(overlay->contentItem(),"videoPointerArea"):nullptr;
    auto pauseTimer=overlay?overlay->findChild<QObject *>("videoSingleClickTimer"):nullptr;
    if(!video||!pointer||!pauseTimer)return false;
    const bool beforeFullscreen=player.fullScreen(),beforePlaying=player.playing();
    QSignalSpy doubleClicks(pointer,SIGNAL(doubleClicked(QQuickMouseEvent*))),pauses(pauseTimer,SIGNAL(triggered()));
    overlay->requestActivate();QTest::qWait(50);
    // QWindow's mouseDClick already emits both press/release pairs; no preceding click.
    QTest::mouseDClick(overlay,Qt::LeftButton,Qt::NoModifier,QPoint(overlay->width()/2,overlay->height()/2),10);
    const bool geometrySettled=until([&] {
        return player.fullScreen()!=beforeFullscreen&&video->visibility()==(player.fullScreen()?QWindow::FullScreen:QWindow::Windowed)&&overlay->isVisible()&&overlay->geometry()==video->geometry();
    },3000);
    QTest::qWait(QGuiApplication::styleHints()->mouseDoubleClickInterval()+80);
    evidence={{"fullscreenBefore",beforeFullscreen},{"fullscreenAfter",player.fullScreen()},{"playingBefore",beforePlaying},{"playingAfter",player.playing()},{"active",player.active()},{"doubleClicks",doubleClicks.size()},{"pauseTimerTriggers",pauses.size()},{"geometrySettled",geometrySettled}};
    return geometrySettled&&player.active()&&player.playing()==beforePlaying&&player.fullScreen()!=beforeFullscreen&&doubleClicks.size()==1&&pauses.isEmpty();
}
bool focusedPlayerControls(QQuickWindow *root,QQuickWindow *video,QQuickWindow *overlay,DesktopPlayer &player,QJsonObject &evidence) {
    auto subtitle=overlay?visual(overlay->contentItem(),"playerSubtitleAction"):nullptr;
    auto volume=overlay?visual(overlay->contentItem(),"playerVolume"):nullptr;
    auto menu=overlay?overlay->findChild<QObject *>("playerSubtitleMenu"):nullptr;
    if(!subtitle||!volume||!menu)return false;
    const int originalVolume=player.volume();const bool originalFullscreen=player.fullScreen();
    overlay->requestActivate();QTest::qWait(70);player.interact();subtitle->forceActiveFocus();
    const bool subtitleFocused=subtitle->hasActiveFocus();const auto subtitleOwned=overlay->property("controlFocused");QTest::keyClick(overlay,Qt::Key_Space);
    const bool opened=until([&]{return menu->property("visible").toBool();},1000);
    if(opened)QTest::keyClick(QGuiApplication::focusWindow()?QGuiApplication::focusWindow():overlay,Qt::Key_Escape);
    player.setVolume(30);volume->forceActiveFocus();const bool volumeFocused=volume->hasActiveFocus();
    QTest::keyClick(overlay,Qt::Key_Right);QTest::qWait(50);const int rightVolume=player.volume();player.setVolume(originalVolume);
    bool timelineKeys=true;qint64 timelineBefore=-1,timelineAfter=-1;double timelineValue=-1;auto timeline=visual(overlay->contentItem(),"playerTimeline");
    if(player.hasVideoFrame()&&timeline&&player.durationMs()>15000) {
        const auto beforeSeek=player.positionMs();timelineBefore=beforeSeek;timeline->forceActiveFocus();QTest::keyClick(overlay,Qt::Key_Right);
        timelineKeys=until([&]{return player.positionMs()>=beforeSeek+8000&&player.positionMs()<=beforeSeek+12000;},1000);timelineAfter=player.positionMs();timelineValue=timeline->property("value").toDouble();player.seek(beforeSeek);
    }
    auto surfaceFocus=overlay->contentItem()->childItems().value(0);bool surfaceSpace=true;
    if(player.hasVideoFrame()&&surfaceFocus) {
        surfaceFocus->forceActiveFocus();const bool playing=player.playing();QTest::keyClick(overlay,Qt::Key_Space);
        surfaceSpace=until([&]{return player.playing()!=playing;},1000);QTest::keyClick(overlay,Qt::Key_Space);
        surfaceSpace=surfaceSpace&&until([&]{return player.playing()==playing;},1000);
    }
    player.setFullScreen(false);until([&]{return video->visibility()==QWindow::Windowed;},3000);
    root->requestActivate();const bool mainActive=until([&]{return QGuiApplication::focusWindow()==root;},1000);
    const bool beforeBackground=player.fullScreen();const auto beforePosition=player.positionMs();const auto ownedBackground=video->property("ownsActiveWindow");
    QTest::keyClick(root,Qt::Key_F);QTest::keyClick(root,Qt::Key_Right);QTest::qWait(100);
    const bool backgroundKeysIgnored=player.fullScreen()==beforeBackground&&qAbs(player.positionMs()-beforePosition)<3000;
    player.setFullScreen(originalFullscreen);until([&]{return video->visibility()==(originalFullscreen?QWindow::FullScreen:QWindow::Windowed);},3000);
    overlay->requestActivate();QTest::qWait(70);if(surfaceFocus)surfaceFocus->forceActiveFocus();
    evidence={{"subtitleFocused",subtitleFocused},{"subtitleOwnsKeys",QJsonValue::fromVariant(subtitleOwned)},{"subtitleSpaceOpened",opened},{"volumeFocused",volumeFocused},{"volumeBefore",30},{"volumeAfterRight",rightVolume},{"timelineArrowSeeks",player.hasVideoFrame()?QJsonValue(timelineKeys):QJsonValue()},{"timelinePositionBefore",timelineBefore},{"timelinePositionAfter",timelineAfter},{"timelineSliderValue",timelineValue},{"mainWindowActive",mainActive},{"ownsWindowDuringBackground",QJsonValue::fromVariant(ownedBackground)},{"backgroundKeysIgnored",backgroundKeysIgnored},{"surfaceSpaceTogglesPlayback",player.hasVideoFrame()?QJsonValue(surfaceSpace):QJsonValue()},{"nativeSurfaceKeysChecked",player.hasVideoFrame()}};
    return subtitleFocused&&opened&&volumeFocused&&rightVolume>30&&timelineKeys&&mainActive&&backgroundKeysIgnored&&surfaceSpace&&player.active();
}
bool playerChromeParity(QQuickWindow *overlay, DesktopPlayer &player, QJsonObject &evidence) {
    player.interact();
    QTest::qWait(180);
    auto item = [overlay](const QString &name) { return visual(overlay->contentItem(), name); };
    const auto close = item("playerCloseAction"), title = item("playerTitle"), favorite = item("playerFavoriteAction");
    const auto tools = item("playerTools"), play = item("playerPlaybackAction"), audio = item("playerAudioAction");
    const auto fullscreen = item("playerFullscreenAction"), timeline = item("playerTimeline"), volume = item("playerVolume");
    if (!close || !title || !favorite || !tools || !play || !audio || !fullscreen || !timeline || !volume) {
        evidence["missingChrome"] = true;
        return false;
    }
    auto bounds = [](QQuickItem *control) {
        return QRectF(control->mapToScene(QPointF()), QSizeF(control->width(), control->height()));
    };
    const auto back = bounds(close), heading = bounds(title), heart = bounds(favorite), bar = bounds(tools);
    const auto primary = bounds(play), secondary = bounds(audio), last = bounds(fullscreen), sound = bounds(volume);
    const bool header = qAbs(back.left()-26)<2 && back.top()>=19 && back.bottom()<110
        && heading.top()>=19 && heading.bottom()<110 && qAbs(heading.left()-back.right()-14)<2
        && heading.right()+12<=heart.left() && qAbs(heart.right()-(overlay->width()-26))<2
        && qAbs(heart.top()-back.top())<2 && title->property("text").toString()==player.title();
    const bool footer = qAbs(bar.bottom()-(overlay->height()-17))<2 && qAbs(primary.left()-26)<2
        && primary.right()<sound.left() && sound.right()<secondary.left() && secondary.right()<last.left()
        && qAbs(last.right()-(overlay->width()-26))<2 && qAbs(last.center().y()-primary.center().y())<2;
    const bool timelineOrder = player.live() ? !timeline->isVisible()
        : timeline->isVisible() && bounds(timeline).bottom()<bar.top() && bounds(timeline).top()>bar.top()-50;
    const bool episode = player.item().value("kind")=="episode";
    const bool hasNext = episode && !player.nextItem().value("id").toString().isEmpty();
    bool iconTargets = true;
    QJsonArray buttons;
    auto check = [&](const QString &name, bool expected=true, int size=34) {
        const auto action = item(name);
        const bool valid = action && action->isVisible()==expected && (!expected ||
            (qAbs(action->width()-size)<1 && qAbs(action->height()-size)<1
             && action->property("text").toString().isEmpty() && !action->property("iconName").toString().isEmpty()
             && !action->property("accessibleLabel").toString().isEmpty()));
        iconTargets = iconTargets && valid;
        buttons.append(QJsonObject{{"name",name},{"expectedVisible",expected},{"valid",valid}});
    };
    for (const auto &name : QStringList{"playerCloseAction","playerFavoriteAction","playerAudioAction",
             "playerSubtitleAction","playerSettingsAction","playerFullscreenAction","playerMuteAction"}) check(name);
    check("playerPlaybackAction",true,40);
    check("playerSeekBackAction",!player.live());
    check("playerSeekAheadAction",!player.live());
    check("playerPreviousChannelAction",player.live());
    check("playerNextChannelAction",player.live());
    check("playerGuideAction",player.live());
    check("playerEpisodesAction",episode);
    check("playerNextEpisodeAction",hasNext);
    const bool compactVolume = volume->isVisible() && qAbs(sound.width()-64)<1;
    evidence = {{"topTitleAndFavorite",header},{"splitPlaybackTools",footer},{"iconTargets",buttons},
                {"timelineAboveTools",timelineOrder},{"compactVolume",compactVolume},{"titleY",heading.top()},
                {"toolsY",bar.top()},{"windowHeight",overlay->height()}};
    return header && footer && iconTargets && timelineOrder && compactVolume;
}
bool minimumPlayerChrome(QQuickWindow *video,QQuickWindow *overlay,DesktopPlayer &player,const QString &output,QJsonObject &evidence) {
    const bool fullscreen=player.fullScreen();const auto previousSize=video->size();
    player.setFullScreen(false);
    if(!until([&]{return video->visibility()==QWindow::Windowed;},3000))return false;
    video->resize(900,620);
    const bool settled=until([&]{return overlay->size()==QSize(900,620);},1000);
    const bool layout=settled&&playerChromeParity(overlay,player,evidence);
    const bool screenshot=layout&&capture(overlay,QDir(output).filePath(player.live()?"player-live-minimum-size.png":"player-minimum-size.png"));
    video->resize(previousSize);player.setFullScreen(fullscreen);
    const bool restored=until([&]{return video->visibility()==(fullscreen?QWindow::FullScreen:QWindow::Windowed)&&overlay->geometry()==video->geometry();},3000);
    evidence["screenshot"]=screenshot;evidence["geometryRestored"]=restored;
    return layout&&screenshot&&restored;
}
bool visibleText(QQuickItem *parent,const QString &text) {
    if(parent->isVisible()&&parent->property("text").toString()==text)return true;
    for(auto child:parent->childItems())if(visibleText(child,text))return true;
    return false;
}
bool settledPanelGeometry(QObject *panel,QQuickItem *action,QQuickWindow *overlay,QJsonObject &evidence) {
    double lastHeight=-1;QElapsedTimer stable;stable.start();
    const bool settled=until([&] {
        const auto height=panel->property("height").toDouble();
        if(qAbs(height-lastHeight)>0.1) { lastHeight=height;stable.restart(); }
        return stable.elapsed()>=120;
    },1000);
    const auto content=panel->property("contentItem").value<QQuickItem *>();
    if(!content)return false;
    const auto origin=content->mapToScene(QPointF(-panel->property("leftPadding").toDouble(),-panel->property("topPadding").toDouble()));
    const QRectF bounds(origin,QSizeF(panel->property("width").toDouble(),panel->property("height").toDouble()));
    const auto trigger=action->mapToScene(QPointF());
    const bool above=bounds.bottom()<=trigger.y()-8;
    const bool inside=bounds.left()>=11&&bounds.right()<=overlay->width()-11&&bounds.top()>=11&&bounds.bottom()<=overlay->height()-11;
    evidence={{"settled",settled},{"x",bounds.x()},{"y",bounds.y()},{"width",bounds.width()},{"height",bounds.height()},{"bottom",bounds.bottom()},{"triggerTop",trigger.y()},{"aboveTrigger",above},{"insideViewport",inside}};
    return settled&&above&&inside;
}
bool playerPanels(QQuickWindow *overlay,DesktopPlayer &player,const QString &output,QJsonObject &evidence,const QString &expectedGuideTitle={}) {
    bool passed=true;QJsonArray panels;
    QList<QPair<QString,QString>> names{{"playerAudioAction","playerAudioMenu"},{"playerSubtitleAction","playerSubtitleMenu"},{"playerSettingsAction","playerSettingsMenu"}};
    if(player.item().value("kind")=="episode")names.insert(2,{"playerEpisodesAction","playerEpisodeMenu"});
    if(player.live())names.insert(2,{"playerGuideAction","playerGuideMenu"});
    for(const auto &entry:names) {
        player.interact();
        auto action=visual(overlay->contentItem(),entry.first);
        if(!action||!action->isVisible()||!action->isEnabled()) {
            panels.append(QJsonObject{{"name",entry.second},{"opened",false},{"error","Required player action is missing, hidden or disabled"}});passed=false;continue;
        }
        const bool clicked=click(overlay,entry.first);auto panel=overlay->findChild<QObject *>(entry.second);
        const bool opened=clicked&&panel&&until([&]{return panel->property("visible").toBool();},1000);
        const bool held=opened&&overlay->property("held").toBool();
        QJsonObject geometry;const bool anchored=opened&&settledPanelGeometry(panel,action,overlay,geometry);
        bool dynamicAnchored=true;QJsonObject dynamicGeometry;
        if(opened&&entry.second=="playerAudioMenu") {
            const auto initialHeight=panel->property("height").toDouble();
            QQmlComponent extraComponent(qmlEngine(overlay),QUrl("qrc:/qml/PlayerMenuItem.qml"));
            auto extra=qobject_cast<QQuickItem *>(extraComponent.create());
            if(extra)extra->setProperty("text","Dynamic track sizing check");
            const bool added=extra&&QMetaObject::invokeMethod(panel,"addItem",Q_ARG(QQuickItem*,extra));
            const bool expanded=added&&until([&]{return panel->property("height").toDouble()>initialHeight+20;},1000);
            dynamicAnchored=expanded&&settledPanelGeometry(panel,action,overlay,dynamicGeometry);
            dynamicGeometry["expanded"]=expanded;
            if(extra) { QMetaObject::invokeMethod(panel,"removeItem",Q_ARG(QQuickItem*,extra));delete extra; }
            QJsonObject restored;const bool restoredAnchor=settledPanelGeometry(panel,action,overlay,restored);dynamicGeometry["restored"]=restored;
            dynamicAnchored=dynamicAnchored&&restoredAnchor;
        }
        bool settingsChanged=true;
        if(opened&&entry.second=="playerSettingsMenu") {
            const auto previousRate=player.rate();const auto previousAspect=player.aspect();
            if(!player.live())for(const auto rate:{0.5,0.75,1.0,1.25,1.5,2.0}) {
                const bool changed=click(overlay,"playerRate-"+QString::number(rate))&&until([&]{return qAbs(player.rate()-rate)<0.001;},1000);
                settingsChanged=settingsChanged&&changed;
            }
            for(const auto &aspect:QStringList{"Otomatik","16:9","4:3"}) {
                const bool changed=click(overlay,"playerAspect-"+aspect)&&until([&]{return player.aspect()==aspect;},1000);
                settingsChanged=settingsChanged&&changed;
            }
            player.setRate(previousRate);player.setAspect(previousAspect);
        }
        const auto panelContent=panel?panel->property("contentItem").value<QQuickItem *>():nullptr;
        const bool guideContent=entry.second!="playerGuideMenu"||!expectedGuideTitle.isEmpty()&&panelContent&&visibleText(panelContent,expectedGuideTitle);
        const bool screenshot=opened&&capture(overlay,QDir(output).filePath((player.live()?"live-":"")+entry.second+".png"));
        QTest::keyClick(QGuiApplication::focusWindow()?QGuiApplication::focusWindow():overlay,Qt::Key_Escape);
        const bool dismissed=panel&&until([&]{return !panel->property("visible").toBool();},1000)&&player.active()&&!overlay->property("held").toBool();
        panels.append(QJsonObject{{"name",entry.second},{"opened",opened},{"holdsWhileOpen",held},{"settingsChoicesWork",settingsChanged},{"guideContentVisible",guideContent},{"geometry",geometry},{"dynamicGeometry",dynamicGeometry},{"screenshot",screenshot},{"escapePreservesPlayback",dismissed}});passed=passed&&opened&&held&&anchored&&dynamicAnchored&&settingsChanged&&guideContent&&screenshot&&dismissed;
    }
    evidence["expectedPanelCount"]=names.size();evidence["panels"]=panels;return passed&&panels.size()==names.size();
}
#ifdef Q_OS_WIN
bool physicalPointerDoubleClick(QQuickWindow *video,QQuickWindow *overlay,DesktopPlayer &player,QJsonObject &evidence) {
    const bool fullscreen=player.fullScreen(),playing=player.playing();
    const auto hwnd=reinterpret_cast<HWND>(overlay->winId());RECT bounds{};
    overlay->requestActivate();QTest::qWait(80);
    if(!GetClientRect(hwnd,&bounds)) { evidence["error"]="GetClientRect failed";return false; }
    POINT point{(bounds.right-bounds.left)/2,(bounds.bottom-bounds.top)/2};
    if(!ClientToScreen(hwnd,&point)||!SetCursorPos(point.x,point.y)) { evidence["error"]="Physical cursor positioning failed";return false; }
    QTest::qWait(80);
    wchar_t hitClass[128]{};GetClassNameW(WindowFromPoint(point),hitClass,128);
    auto pointer=visual(overlay->contentItem(),"videoPointerArea");auto surface=visual(video->contentItem(),"nativeVideoSurface");
    QSignalSpy doubleClicks(pointer,SIGNAL(doubleClicked(QQuickMouseEvent*))),nativeMoves(surface,SIGNAL(pointerActivity(QPointF)));
    INPUT inputs[2]{};inputs[0].type=INPUT_MOUSE;inputs[0].mi.dwFlags=MOUSEEVENTF_LEFTDOWN;inputs[1].type=INPUT_MOUSE;inputs[1].mi.dwFlags=MOUSEEVENTF_LEFTUP;
    if(SendInput(2,inputs,sizeof(INPUT))!=2) { evidence["error"]="First physical click was rejected";return false; }
    QTest::qWait(80);
    if(SendInput(2,inputs,sizeof(INPUT))!=2) { evidence["error"]="Second physical click was rejected";return false; }
    const bool toggled=until([&]{return player.fullScreen()!=fullscreen;},3000);
    QTest::qWait(QGuiApplication::styleHints()->mouseDoubleClickInterval()+80);
    evidence={{"fullscreenBefore",fullscreen},{"fullscreenAfter",player.fullScreen()},{"playingBefore",playing},{"playingAfter",player.playing()},{"active",player.active()},{"qmlDoubleClicks",doubleClicks.size()},{"nativePointerEvents",nativeMoves.size()},{"cursorX",static_cast<int>(point.x)},{"cursorY",static_cast<int>(point.y)},{"hitWindowClass",QString::fromWCharArray(hitClass)}};
    const bool passed=toggled&&player.active()&&player.playing()==playing&&doubleClicks.size()==1;
    player.setFullScreen(fullscreen);until([&]{return video->visibility()==(fullscreen?QWindow::FullScreen:QWindow::Windowed);},3000);
    if(GetClientRect(hwnd,&bounds)) { POINT idle{(bounds.right-bounds.left)/2,(bounds.bottom-bounds.top)/2};if(ClientToScreen(hwnd,&idle))SetCursorPos(idle.x,idle.y); }
    QTest::qWait(80);return passed;
}
#endif
}

int main(int argc,char **argv) {
    Q_INIT_RESOURCE(desktop_resources);
    QGuiApplication app(argc,argv);
    qInstallMessageHandler(logMessage);
    auto argument=[&](const QString &name) { const auto args=app.arguments();const auto index=args.indexOf(name);return index>=0&&index+1<args.size()?args[index+1]:QString(); };
    const auto output=QFileInfo(argument("--output")).absoluteFilePath();
    const auto media=argument("--media");
    const auto codecs=argument("--codec-fixtures");
    const bool catalogOnly=app.arguments().contains("--catalog-only");
    if(argument("--output").isEmpty() || (!catalogOnly&&!app.arguments().contains("--close-probe-child")&&!QFileInfo(media).isFile())) { qCritical("ui_smoke --output DIRECTORY --media LOCAL_VIDEO [--artwork-dir DIRECTORY]"); return 2; }
    QDir().mkpath(output);
    if(app.arguments().contains("--close-probe-child"))return isolatedCloseProbe(app,output,media);
    QJsonObject report{{"passed",false},{"localMediaPlaying",false},{"fixtureHttp",false},{"catalogOnly",catalogOnly},{"platform",QSysInfo::productType()}};
    auto finish=[&](const QString &failure,int result) { report["error"]=failure;report["qmlErrors"]=QJsonArray::fromStringList(qmlErrors); QFile file(QDir(output).filePath("smoke.json"));if(file.open(QIODevice::WriteOnly))file.write(QJsonDocument(report).toJson()); if(!failure.isEmpty())qCritical("%s",qPrintable(failure));return result; };
    QString artwork=argument("--artwork-dir");
    if(artwork.isEmpty()) artwork=QDir::current().filePath("apps/tv-android/app/src/androidTest/assets/discovery");
    if(!QFileInfo(QDir(artwork).filePath("movie-0.jpg")).isFile()) return finish("Existing fixture artwork was not found",3);
    FixtureServer fixture; if(!fixture.isListening())return finish("Loopback fixture server did not start",4);
    QTemporaryDir storage; RepositoryOptions options; options.apiBase=fixture.base(); options.storageDirectory=storage.path(); options.allowLoopbackForTests=true;
    DesktopRepository repository(options); DesktopPlayer player(nullptr,true);
    ArtworkFactory factory(artwork); QQmlApplicationEngine engine;
    installDesktop(engine,repository,player);
    engine.setNetworkAccessManagerFactory(&factory);
    engine.load(QUrl("qrc:/qml/Root.qml"));
    if(engine.rootObjects().isEmpty())return finish("Production QML did not create a window",5);
    auto root=qobject_cast<QQuickWindow *>(engine.rootObjects().first());
    if(!root || !until([&]{return root->isVisible();}))return finish("Production window did not become visible",6);
    repository.restore();
    if(!until([&]{return !repository.bootstrapping();}))return finish("Session restore did not settle",6);
    if(!until([&]{return !repository.pairingQrSource().isEmpty();}))return finish("QR login did not become available",7);
    if(!capture(root,QDir(output).filePath("login.png")))return finish("Login screenshot failed",7);
    if(visual(root->contentItem(),"loginCode")||!visual(root->contentItem(),"emailLoginAction"))return finish("Email login control is missing or the old code input remains",7);
    auto email=visual(root->contentItem(),"emailAddress"), password=visual(root->contentItem(),"emailPassword");
    auto code=visual(root->contentItem(),"emailOneTimeCode"), submit=visual(root->contentItem(),"emailLoginAction");
    if(!email || !password || !code || !email->isVisible() || !password->isVisible() || code->isVisible() || submit->isEnabled())
        return finish("Native login fields or initial validation missing",7);
    BrowserLoginRecorder browser;
    QDesktopServices::setUrlHandler("https", &browser, "record");
    auto enterEmail = [&] {
        email->setProperty("text",QStringLiteral("preview@example.test"));
        QMetaObject::invokeMethod(email,"textEdited");
        return repository.pairingQrSource().isEmpty();
    };
    auto signedIn = [&] {return repository.authenticated() && repository.welcomeVisible() && !repository.busy();};
    auto signedOut = [&] {return !repository.authenticated() && !repository.pairingQrSource().isEmpty();};
    if(!enterEmail() || submit->isEnabled())return finish("Typing an email did not stop QR login or allowed a blank password",7);
    password->setProperty("text",QStringLiteral(" fixture password "));
    if(password->property("displayText").toString()==password->property("text").toString() ||
       !click(root,"emailLoginAction") || !until(signedIn) || !password->property("text").toString().isEmpty())
        return finish("Native password login or credential clearing failed: "+repository.error(),7);
    repository.logout();
    if(!until(signedOut) || !enterEmail() || !click(root,"emailChangeMethod") || !click(root,"emailLoginAction") ||
       !until([&]{return repository.emailCodePending() && code->isVisible() && !repository.emailLoginPending();}))
        return finish("Native login code request failed: "+repository.error(),7);
    code->setProperty("text",QStringLiteral("01234"));
    auto resend=visual(root->contentItem(),"emailResend");
    if(submit->isEnabled() || !resend || !resend->isVisible() || resend->isEnabled())
        return finish("Native login code length or resend limit not enforced",7);
    code->setProperty("text",QStringLiteral("012345"));
    code->forceActiveFocus();
    QTest::keyClick(root,Qt::Key_Return);
    if(!until(signedIn) || !code->property("text").toString().isEmpty())return finish("Native code verification failed: "+repository.error(),7);
    QDesktopServices::unsetUrlHandler("https");
    if(!browser.url.isEmpty())return finish("Native email sign-in attempted to open a browser",7);
    report["nativeEmailLogin"]=QJsonObject{{"password",true},{"oneTimeCode",true},{"browserOpened",false}};
    repository.logout();
    if(!until(signedOut))return finish("QR login did not resume after email logout",7);
    fixture.deviceApproved = true;
    if(!until([&]{return repository.authenticated()&&repository.welcomeVisible();}))return finish("Welcome fixture offer failed: "+repository.error(),8);
    if(!capture(root,QDir(output).filePath("welcome.png")))return finish("Welcome screenshot failed",8);
    if(!click(root,"welcome-trial"))return finish("Welcome trial control failed",8);
    if(!until([&]{return !repository.welcomeVisible()&&!repository.busy();}))return finish("Welcome choice failed",8);
    if(!until([&]{return repository.authenticated()&&!repository.busy()&&!repository.hero().isEmpty()&&repository.shelves().size()>0;}))return finish("Fixture login/home catalog failed: "+repository.error(),8);
    auto collector=repository.findChild<DesktopAnalytics*>();if(!collector||!until([&]{return repository.analyticsAvailable()&&repository.analyticsChoice()=="accepted"&&!repository.analyticsPromptVisible();}))return finish("Analytics forced acceptance did not become available",75);
    if(visual(root->contentItem(),"analyticsConsentDialog")||visual(root->contentItem(),"analyticsAccept")||visual(root->contentItem(),"analyticsDecline"))return finish("Analytics consent popup is still present",76);
    if(!repository.account()["canPlay"].toBool())return finish("Analytics acceptance changed content access",76);
    if(!click(root,"nav-account")||!until([&]{return repository.route()=="account";}))return finish("Account navigation failed",77);
    const QSize normalSize = root->size();
    const int usableHeight = root->screen()->availableGeometry().height() - 64;
    if (usableHeight > normalSize.height()) root->resize(normalSize.width(), qMin(1100,usableHeight));
    QTest::qWait(150);
    if(visual(root->contentItem(),"analyticsConsentSetting")||!capture(root,QDir(output).filePath("account-without-analytics-consent.png")))return finish("Analytics account consent control is still present",77);
    report["analyticsConsent"]=QJsonObject{{"configuredLoopbackOnly",true},{"forcedAccepted",true},{"popupAbsent",true},{"accountControlAbsent",true}};
    root->resize(normalSize);if(!click(root,"nav-home"))return finish("Account return failed",78);
    if(!until([&]{return homeAtTop(root);}))return finish("Initial home title/hero did not settle at top",9);
    if(!capture(root,QDir(output).filePath("home.png")))return finish("Home screenshot failed",9);
    if(!homeAtTop(root))return finish("Initial home shifted after settling",9);
    if(!click(root,"nav-live"))return finish("Live navigation failed",10);
    if(!until([&]{return !repository.busy()&&repository.rowCount()>=12&&!repository.items().isEmpty()&&repository.items().first().toMap()["kind"]=="live";}))return finish("Live catalog failed",10);
    if(!capture(root,QDir(output).filePath("live.png")))return finish("Live screenshot failed",11);
    if(!click(root,"categoryAction"))return finish("Category panel action failed",11);
    if(!until([&]{auto list=visual(root->contentItem(),"categoryList");return list&&list->isVisible()&&list->property("count").toInt()>1;}))return finish("Category panel list failed",11);
    if(!capture(root,QDir(output).filePath("categories.png")))return finish("Category screenshot failed",11);
    if(!readableSelectIndicator(root->contentItem()))return finish("Country selector did not provide its readable indicator",55);
    QTest::keyClick(root,Qt::Key_Escape);
    auto channel=repository.items().first().toMap(); repository.toggleFavorite(channel);
    if(!until([&]{return repository.isFavorite(channel);}))return finish("Favorite action failed",12);
    if(!click(root,"nav-home")||!until([&]{return repository.route()=="home"&&homeAtTop(root);}))return finish("Archive-to-home scroll reset failed",12);
    if(!capture(root,QDir(output).filePath("home-return.png"))||!homeAtTop(root))return finish("Archive-to-home position shifted",12);
    if(!click(root,"categoryAction")||!until([&]{auto list=visual(root->contentItem(),"categoryList");return list&&list->isVisible()&&list->property("count").toInt()>1;}))return finish("Home category panel did not open",84);
    if(!capture(root,QDir(output).filePath("home-categories.png")))return finish("Home category screenshot failed",84);
    QTest::keyClick(root,Qt::Key_Escape);
    QTest::qWait(120);
    if(!click(root,"sidebarSearch")||!until([&]{auto field=visual(root->contentItem(),"quickSearchInput");return field&&field->hasActiveFocus();}))return finish("Sidebar search did not receive focus",84);
    auto quick=visual(root->contentItem(),"quickSearchInput");
    quick->setProperty("text",QString::fromUtf8("Fısıltı"));
    QMetaObject::invokeMethod(quick,"textEdited");
    if(!until([&]{auto results=visual(root->contentItem(),"quickSearchResults");return results&&results->property("count").toInt()==1;}))return finish("Sidebar search did not match",84);
    if(!capture(root,QDir(output).filePath("quick-search.png")))return finish("Sidebar search screenshot failed",84);
    QTest::keyClick(root,Qt::Key_Escape);
    QTest::qWait(120);
    if(repository.route()!="home"||!repository.query().isEmpty())return finish("Sidebar search changed home filters",84);
    if(!search(root,"Işık"))return finish("Search input failed",13);
    if(!until([&]{return repository.items().isEmpty();}))return finish("Empty search did not settle",13);
    if(!capture(root,QDir(output).filePath("empty-search.png")))return finish("Empty search screenshot failed",14);
    if(!search(root,"Fısıltı"))return finish("Search input failed",15);
    if(!until([&]{return repository.items().size()==1&&repository.items().first().toMap()["title"].toString().contains("Fısıltı");}))return finish("Turkish search did not match",15);
    if(!capture(root,QDir(output).filePath("search.png")))return finish("Search screenshot failed",16);
    if(!click(root,"nav-movies")||!until([&]{return !repository.busy()&&repository.route()=="movies"&&!repository.items().isEmpty()&&repository.items().first().toMap()["kind"]=="movie";}))return finish("Movie navigation failed on "+repository.route()+" count "+QString::number(repository.rowCount())+": "+repository.error(),85);
    if(!capture(root,QDir(output).filePath("movies.png")))return finish("Movie archive screenshot failed",85);
    auto pageView=visual(root->contentItem(),"browsePage");
    if(!pageView||!click(root,"pageNext")||!until([&]{return pageView->property("number").toInt()==2;}))return finish("Next page failed",86);
    if(!click(root,"pageBack")||!until([&]{return pageView->property("number").toInt()==1;}))return finish("Previous page failed",87);
    if(!click(root,"nav-series"))return finish("Series navigation failed",17);
    if(!until([&]{return repository.items().size()==3&&repository.items().first().toMap()["kind"]=="series";}))return finish("Series catalog failed",17);
    QTest::qWait(250);
    const auto seriesControl=visibleSeriesButton(root->contentItem(),QRectF(230,80,root->width()-250,root->height()-100));
    if(seriesControl.isEmpty()||!click(root,seriesControl))return finish("Series details control failed",18);
    if(!until([&]{return repository.seriesDetail()["seasons"].toList().size()==2;}))return finish("Series detail failed",18);
    const auto verifiedDetail=repository.seriesDetail();
    if(!capture(root,QDir(output).filePath("series.png")))return finish("Series screenshot failed",19);
    if(!readableSelectIndicator(root->contentItem()))return finish("Season selector did not provide its readable indicator",55);
    report["comboIndicators"]=true;
    QTest::keyClick(root,Qt::Key_Escape); if(!click(root,"nav-account"))return finish("Account navigation failed",20); QTest::qWait(100);
    fixture.trialActive=true;repository.refresh();
    if(!until([&]{return !repository.busy()&&repository.trialCountdownStatus()=="active";}))return finish("Trial countdown did not load",82);
    auto trialLabel=visual(root->contentItem(),"accountTrialCountdown");
    const bool trialVisible=trialLabel&&trialLabel->isVisible()&&trialLabel->property("text").toString().startsWith(QString::fromUtf8("Deneme · "))&&repository.trialRemainingSeconds()>10700&&repository.trialRemainingSeconds()<=10800;
    if(!trialVisible||!capture(root,QDir(output).filePath("account-trial-countdown.png")))return finish("Trial countdown was not rendered",82);
    fixture.trialActive=false;repository.refresh();
    if(!until([&]{return !repository.busy()&&repository.trialCountdownStatus()=="none";}))return finish("Paid upgrade did not clear trial countdown",83);
    if(trialLabel->isVisible())return finish("Paid account retained trial countdown",83);
    report["trialCountdown"]=QJsonObject{{"rendered",trialVisible},{"paidUpgradeClears",true},{"serverDeadlinePreserved",true}};
    if(!capture(root,QDir(output).filePath("account.png")))return finish("Account screenshot failed",20);
    root->resize(900,620); QTest::qWait(100);
    if(!capture(root,QDir(output).filePath("minimum-size.png")))return finish("Minimum size screenshot failed",21);
    root->resize(normalSize);
    fixture.accessActive=false;repository.refresh();
    if(!until([&]{auto expired=visual(root->contentItem(),"expiredAccessPage");return repository.authenticated()&&!repository.busy()&&repository.account()["canPlay"]==false&&expired&&expired->isVisible();}))return finish("Authenticated expired account did not show its access screen",44);
    auto browse=visual(root->contentItem(),"browsePage"),loginInput=visual(root->contentItem(),"emailLoginAction");
    if(!browse||browse->isVisible()||!loginInput||loginInput->isVisible())return finish("Expired account showed a catalog or login form",45);
    for(const auto &name:QStringList{"expiredPackages","expiredRefresh","expiredSupport","expiredLogout"}) { auto action=visual(root->contentItem(),name);if(!action||!action->isVisible()||!action->isEnabled())return finish("Expired access action missing: "+name,46); }
    if(!capture(root,QDir(output).filePath("expired-access.png")))return finish("Expired access screenshot failed",47);
    const auto checked=fixture.accountRequests;
    if(!click(root,"expiredRefresh")||!until([&]{return fixture.accountRequests>checked&&!repository.busy();}))return finish("Expired account recheck did not reach the fixture",48);
    fixture.accessActive=true;
    if(!click(root,"expiredRefresh")||!until([&]{return !repository.busy()&&repository.account()["canPlay"]==true;}))return finish("Renewed account did not restore access",49);
    report["expiredAccess"]=true;
    const bool http=fixture.paths.contains("/auth/device/token")&&!fixture.paths.contains("/auth/login-by-code")&&fixture.paths.contains("/me/provider-session")&&fixture.paths.contains("/me/personal-library")&&fixture.actions.contains("get_vod_streams")&&fixture.actions.contains("get_live_streams")&&fixture.actions.contains("get_series_info")&&!fixture.paths.contains("/me/native");
    report["fixtureHttp"]=http;
    if(!http)return finish("Required fixture HTTP flows were not exercised",22);
    if(!qmlErrors.isEmpty())return finish("Production QML reported runtime errors",23);
    if(catalogOnly) {
        if(QFileInfo(media).isFile()) {
            const auto probeItem=verifiedDetail["seasons"].toList().first().toMap()["episodes"].toList().first().toMap();
            player.open({{"item",probeItem},{"url",QUrl::fromLocalFile(QFileInfo(media).absoluteFilePath()).toString()},{"expiresAt",fixture.expiry},{"scope",repository.scope()},{"resumeMs",0},{"next",QVariantMap{}}});
            QQuickWindow *overlay=nullptr;
            if(!until([&]{for(auto window:QGuiApplication::topLevelWindows())if(window->objectName()=="playerOverlay"&&window->isVisible())overlay=qobject_cast<QQuickWindow *>(window);return overlay!=nullptr;}))return finish("Menu probe player overlay missing",40);
            if(!click(overlay,"playerSubtitleAction"))return finish("Menu probe subtitle button missing",40);
            auto menu=overlay->findChild<QObject *>("playerSubtitleMenu");
            if(!menu||!until([&]{return menu->property("visible").toBool();}))return finish("Menu probe subtitle menu missing",41);
            QTest::keyClick(QGuiApplication::focusWindow()?QGuiApplication::focusWindow():overlay,Qt::Key_Escape);
            if(!until([&]{return !menu->property("visible").toBool();})||!player.active())return finish(QString("Subtitle menu Escape failed: active=%1 visible=%2").arg(player.active()).arg(menu->property("visible").toBool()),42);
            QQuickWindow *video=nullptr;for(auto window:QGuiApplication::topLevelWindows())if(window->objectName()=="playerWindow")video=qobject_cast<QQuickWindow *>(window);
            QJsonObject chrome;const bool chromePassed=playerChromeParity(overlay,player,chrome);report["playerChrome"]=chrome;
            if(!chromePassed)return finish("Player controls diverge from macOS hierarchy: "+QString::fromUtf8(QJsonDocument(chrome).toJson(QJsonDocument::Compact)),57);
            QJsonObject panels;const bool panelsPassed=playerPanels(overlay,player,output,panels);report["playerPanels"]=panels;
            if(!panelsPassed)return finish("Player panels failed: "+QString::fromUtf8(QJsonDocument(panels).toJson(QJsonDocument::Compact)),58);
            QJsonObject minimum;const bool minimumPassed=minimumPlayerChrome(video,overlay,player,output,minimum);report["minimumPlayerChrome"]=minimum;
            if(!minimumPassed)return finish("Minimum player layout failed: "+QString::fromUtf8(QJsonDocument(minimum).toJson(QJsonDocument::Compact)),59);
            QJsonArray pointerChecks;
            for(int direction=0;direction<2;++direction) { QJsonObject evidence;const bool passed=doubleClickOnlyChangesFullscreen(video,overlay,player,evidence);pointerChecks.append(evidence);report["pointerDispatch"]=pointerChecks;if(!passed)return finish("Pointer fullscreen probe failed: "+QString::fromUtf8(QJsonDocument(evidence).toJson(QJsonDocument::Compact)),51); }
            if(!duplicatePointerCoordinatesIgnored(video))return finish("Duplicate pointer coordinates counted as new movement",56);
            report["pointerCoordinateDedupe"]=true;
            QJsonObject focused;const bool focusedPassed=focusedPlayerControls(root,video,overlay,player,focused);report["focusedControlAudit"]=focused;
            if(!focusedPassed)return finish("Focused player controls failed: "+QString::fromUtf8(QJsonDocument(focused).toJson(QJsonDocument::Compact)),53);
            report["menuEscapePreserved"]=true;player.close();
        }
        return finish("Catalog preview only; native Windows playback remains unverified",0);
    }
    if(!QFileInfo(QDir(codecs).filePath("h264-mp2.ts")).isFile()||!QFileInfo(QDir(codecs).filePath("two-audio-subtitles.mkv")).isFile())return finish("Full playback verification requires --codec-fixtures DIRECTORY",34);
    QVariantMap item=verifiedDetail["seasons"].toList().first().toMap()["episodes"].toList().first().toMap();
    player.open({{"item",item},{"url",QUrl::fromLocalFile(QFileInfo(media).absoluteFilePath()).toString()},{"expiresAt",fixture.expiry},{"scope",repository.scope()},{"resumeMs",0},{"next",repository.nextEpisode(item)}});
    if(!until([&]{return player.active()&&player.playing()&&player.hasVideoFrame()&&player.positionMs()>250;},30000))return finish("Native VLC did not produce real local video: "+player.error(),24);
    report["localMediaPlaying"]=true;
    player.interact();
    QQuickWindow *video=nullptr; for(auto window:QGuiApplication::topLevelWindows())if(auto quick=qobject_cast<QQuickWindow *>(window);quick&&quick!=root&&quick->isVisible()&&quick->color()==QColor("black"))video=quick;
    if(!video || !capture(video,QDir(output).filePath("player.png")))return finish("Native player screenshot failed",25);
    QQuickWindow *overlay=nullptr;for(auto window:QGuiApplication::topLevelWindows())if(window->objectName()=="playerOverlay")overlay=qobject_cast<QQuickWindow *>(window);
    if(!overlay)return finish("Player controls window missing",50);
    QJsonObject chrome;const bool chromePassed=playerChromeParity(overlay,player,chrome);report["playerChrome"]=chrome;
    if(!chromePassed)return finish("Player controls diverge from macOS hierarchy: "+QString::fromUtf8(QJsonDocument(chrome).toJson(QJsonDocument::Compact)),57);
    QJsonObject panels;const bool panelsPassed=playerPanels(overlay,player,output,panels);report["playerPanels"]=panels;
    if(!panelsPassed)return finish("Player panels failed: "+QString::fromUtf8(QJsonDocument(panels).toJson(QJsonDocument::Compact)),58);
    QJsonObject minimum;const bool minimumPassed=minimumPlayerChrome(video,overlay,player,output,minimum);report["minimumPlayerChrome"]=minimum;
    if(!minimumPassed)return finish("Minimum player layout failed: "+QString::fromUtf8(QJsonDocument(minimum).toJson(QJsonDocument::Compact)),59);
    QJsonArray pointerChecks;
    for(int direction=0;direction<2;++direction) { QJsonObject evidence;const bool passed=doubleClickOnlyChangesFullscreen(video,overlay,player,evidence);pointerChecks.append(evidence);report["pointerDispatch"]=pointerChecks;if(!passed)return finish("Video double-click failed: "+QString::fromUtf8(QJsonDocument(evidence).toJson(QJsonDocument::Compact)),51); }
    report["doubleClickPreservedPlayback"]=true;
    if(!duplicatePointerCoordinatesIgnored(video))return finish("Duplicate pointer coordinates counted as new movement",56);
    report["pointerCoordinateDedupe"]=true;
    QString firstUiFailure;int firstUiExit=0;QJsonArray uiFailures;
    auto recordUiFailure=[&](int code,const QString &message) { if(firstUiFailure.isEmpty()){firstUiFailure=message;firstUiExit=code;}uiFailures.append(QJsonObject{{"exitCode",code},{"message",message}});report["uiGateFailures"]=uiFailures; };
    QJsonObject focused;const bool focusedPassed=focusedPlayerControls(root,video,overlay,player,focused);report["focusedControls"]=focused;
    report["focusedPlayerControls"]=focusedPassed;
    if(!focusedPassed)recordUiFailure(53,"Focused player controls failed: "+QString::fromUtf8(QJsonDocument(focused).toJson(QJsonDocument::Compact)));
#ifdef Q_OS_WIN
    QJsonObject physical;bool physicalPassed=false;
    if(player.active()&&player.playing()&&player.hasVideoFrame())physicalPassed=physicalPointerDoubleClick(video,overlay,player,physical);
    else physical={{"skipped",true},{"reason","Native playback prerequisites no longer hold"},{"active",player.active()},{"playing",player.playing()},{"hasVideoFrame",player.hasVideoFrame()}};
    report["physicalPointer"]=physical;report["physicalPointerPassed"]=physicalPassed;
    if(!physicalPassed)recordUiFailure(54,"Physical desktop double-click failed: "+QString::fromUtf8(QJsonDocument(physical).toJson(QJsonDocument::Compact)));
#endif
    if(player.active()&&player.playing()&&player.hasVideoFrame()) {
        auto nativeSurface=visual(video->contentItem(),"nativeVideoSurface"),mouseArea=visual(overlay->contentItem(),"videoPointerArea");
        auto hover=overlay->findChild<QObject *>("videoHover");
        QSignalSpy nativeMoves(nativeSurface,SIGNAL(pointerActivity(QPointF))),hoverPoints(hover,SIGNAL(pointChanged())),mousePositions(mouseArea,SIGNAL(positionChanged(QQuickMouseEvent*)));
        player.interact();QElapsedTimer idleClock;idleClock.start();
        const bool hidden=until([&]{return !player.controlsVisible();},4000);report["controlsAutoHide"]=hidden;
        auto timeline=visual(overlay->contentItem(),"playerTimeline"),volume=visual(overlay->contentItem(),"playerVolume");
        QJsonObject idle{{"elapsedMs",idleClock.elapsed()},{"playing",player.playing()},{"positionMs",player.positionMs()},{"durationMs",player.durationMs()},{"controlsVisible",player.controlsVisible()},{"loading",player.loading()},{"error",player.error()},{"held",overlay->property("held").toBool()},{"menuOpen",overlay->property("menuOpen").toBool()},{"controlFocused",overlay->property("controlFocused").toBool()},{"timelinePressed",timeline&&timeline->property("pressed").toBool()},{"volumePressed",volume&&volume->property("pressed").toBool()},{"nativeHoldCount",player.controlHoldCount()},{"nativePointerEvents",nativeMoves.size()},{"hoverPointEvents",hoverPoints.size()},{"mousePositionEvents",mousePositions.size()},{"overlayActive",overlay->isActive()},{"videoActive",video->isActive()}};
        report["idleDiagnostics"]=idle;
        if(!hidden)recordUiFailure(26,"Player controls did not hide after idle: "+QString::fromUtf8(QJsonDocument(idle).toJson(QJsonDocument::Compact)));
    } else {
        report["controlsAutoHide"]=false;report["idleDiagnostics"]=QJsonObject{{"skipped",true},{"reason","Native playback prerequisites no longer hold"},{"active",player.active()},{"playing",player.playing()},{"hasVideoFrame",player.hasVideoFrame()}};
        recordUiFailure(26,"Idle test skipped because native playback prerequisites no longer hold");
    }
    if(!firstUiFailure.isEmpty())return finish(firstUiFailure,firstUiExit);
    player.togglePause();if(!until([&]{return !player.playing()&&player.controlsVisible();}))return finish("Pause/controls state failed",27);
    player.close();if(!until([&]{return !player.active();}))return finish("Player did not close",28);
    auto openLocal=[&](QVariantMap selected,const QString &path) { player.open({{"item",selected},{"url",QUrl::fromLocalFile(QFileInfo(path).absoluteFilePath()).toString()},{"expiresAt",fixture.expiry},{"scope",repository.scope()},{"resumeMs",0},{"next",QVariantMap{}}}); };
    auto playable=[](const QVariantList &tracks) { QList<int> result;for(const auto &entry:tracks)if(entry.toMap()["id"].toInt()>=0)result.append(entry.toMap()["id"].toInt());return result; };
    QVariantMap live=channel;live["extension"]="ts";
    QSignalSpy falseEnd(&player,&DesktopPlayer::playRequested);
    openLocal(live,QDir(codecs).filePath("h264-mp2.ts"));
    if(!until([&]{return player.playing()&&player.hasVideoFrame()&&player.positionMs()>250&&playable(player.audioTracks()).size()>=1;},30000))return finish("TS/MP2 fixture did not decode video and audio: "+player.error(),35);
    if(!player.live()||!falseEnd.isEmpty()||player.nextCountdown()!=0)return finish("Live TS fixture incorrectly advanced an episode",36);
    player.interact();if(!capture(video,QDir(output).filePath("ts-player.png")))return finish("TS player screenshot failed",37);
    if(!until([&]{return !repository.programmes().isEmpty();},3000))return finish("Live guide fixture did not load",60);
    QJsonObject livePanels;const bool livePanelsPassed=playerPanels(overlay,player,output,livePanels,repository.programmes().first().toMap().value("title").toString());report["livePlayerPanels"]=livePanels;
    if(!livePanelsPassed)return finish("Live player panels failed: "+QString::fromUtf8(QJsonDocument(livePanels).toJson(QJsonDocument::Compact)),61);
    QJsonObject liveMinimum;const bool liveMinimumPassed=minimumPlayerChrome(video,overlay,player,output,liveMinimum);report["liveMinimumPlayerChrome"]=liveMinimum;
    if(!liveMinimumPassed)return finish("Live minimum player layout failed: "+QString::fromUtf8(QJsonDocument(liveMinimum).toJson(QJsonDocument::Compact)),62);
    player.close();
    openLocal(item,QDir(codecs).filePath("two-audio-subtitles.mkv"));
    if(!until([&]{return player.playing()&&player.hasVideoFrame()&&playable(player.audioTracks()).size()>=2&&playable(player.subtitleTracks()).size()>=1;},30000))return finish("MKV fixture did not expose both audio tracks and subtitles: "+player.error(),38);
    const auto audio=playable(player.audioTracks()),subtitles=playable(player.subtitleTracks());
    player.selectAudio(audio[1]);player.selectSubtitle(subtitles[0]);
    QTest::qWait(2400);
    if(player.audioTrack()!=audio[1]||player.subtitleTrack()!=subtitles[0]||!player.playing())return finish("MKV selected audio/subtitle IDs did not persist after native track polling",39);
    overlay=root->findChild<QQuickWindow *>("playerOverlay");
    if(!overlay)for(auto window:QGuiApplication::topLevelWindows())if(window->objectName()=="playerOverlay")overlay=qobject_cast<QQuickWindow *>(window);
    const auto subtitleMenu=overlay?overlay->findChild<QObject *>("playerSubtitleMenu"):nullptr;
    if(!subtitleMenu||subtitleMenu->property("count").toInt()!=subtitles.size()+1)return finish("Subtitle menu duplicated its off entry or omitted a track",52);
    for(const auto &names:QList<QPair<QString,QString>>{{"playerAudioAction","playerAudioMenu"},{"playerSubtitleAction","playerSubtitleMenu"}}) {
        // The controls can be idle after track polling. The first click must work
        // without an extra mouse move or an animation delay.
        player.interact();
        if(!click(overlay,names.first)) {
            auto action=visual(overlay->contentItem(),names.first);
            return finish(QString("Track menu control failed: %1, controls=%2, visible=%3, enabled=%4")
                .arg(names.first).arg(player.controlsVisible()).arg(action&&action->isVisible()).arg(action&&action->isEnabled()),40);
        }
        auto menu=overlay->findChild<QObject *>(names.second);
        if(!menu||!until([&]{return menu->property("visible").toBool();}))return finish("Track menu did not open",41);
        QTest::keyClick(QGuiApplication::focusWindow()?QGuiApplication::focusWindow():overlay,Qt::Key_Escape);
        if(!until([&]{return !menu->property("visible").toBool();})||!player.active())return finish(QString("Track menu Escape failed: active=%1 visible=%2").arg(player.active()).arg(menu->property("visible").toBool()),42);
    }
    player.interact();if(!capture(video,QDir(output).filePath("mkv-player.png")))return finish("MKV player screenshot failed",43);
    report["codecFixtures"]=QJsonObject{{"tsMp2",true},{"mkvTracks",true}};
    player.close();
    QFile corrupt(QDir(storage.path()).filePath("corrupt.avi"));
    if(!corrupt.open(QIODevice::WriteOnly))return finish("Corrupt-media fixture could not be created",30);
    corrupt.write("RIFF\x20\x00\x00\x00" "AVI LIST\x10\x00\x00\x00" "hdrlinvalid-local-fixture");corrupt.close();
    QObject::disconnect(&player,&DesktopPlayer::refreshRequested,&repository,&DesktopRepository::refreshPlayback);
    QSignalSpy refresh(&player,&DesktopPlayer::refreshRequested);
    player.open({{"item",item},{"url",QUrl::fromLocalFile(corrupt.fileName()).toString()},{"expiresAt",fixture.expiry},{"scope",repository.scope()},{"resumeMs",0},{"next",repository.nextEpisode(item)}});
    if(!until([&]{return !refresh.isEmpty();},35000))return finish("Corrupt local media did not enter bounded recovery",31);
    const auto episodes=verifiedDetail["seasons"].toList().first().toMap()["episodes"].toList();
    if(episodes.size()<2)return finish("Second episode fixture missing",32);
    const auto second=episodes[1].toMap();
    player.open({{"item",second},{"url",QUrl::fromLocalFile(QFileInfo(media).absoluteFilePath()).toString()},{"expiresAt",fixture.expiry},{"scope",repository.scope()},{"resumeMs",0},{"next",repository.nextEpisode(second)}});
    if(!until([&]{return player.item()["id"]==second["id"]&&player.playing()&&player.hasVideoFrame()&&player.positionMs()>250;},30000))return finish("New selection did not supersede recovery",33);
    report["recoverySelectionPreserved"]=true;
    player.close();
    QJsonArray closeProofs;
    for(int mode=0;mode<3;++mode) {
        const auto directory=QDir(output).filePath(QString("close-%1").arg(mode));QDir().mkpath(directory);
        QStringList args{"--close-probe-child","--output",directory};if(mode>0)args<<"--media"<<QFileInfo(media).absoluteFilePath();if(mode==2)args<<"--close-probe-stopped";
        QProcess child;child.start(QCoreApplication::applicationFilePath(),args);
        const bool started=child.waitForStarted(3000);const bool exited=started&&until([&]{return child.state()==QProcess::NotRunning;},8000);
        QFile log(QDir(directory).filePath("process.log"));if(log.open(QIODevice::WriteOnly))log.write(child.readAllStandardOutput()+child.readAllStandardError());
        QFile proofFile(QDir(directory).filePath("close-probe.json"));QJsonObject proof;if(proofFile.open(QIODevice::ReadOnly))proof=QJsonDocument::fromJson(proofFile.readAll()).object();
        proof["processStarted"]=started;proof["processExited"]=exited;proof["normalProcessExit"]=exited&&child.exitStatus()==QProcess::NormalExit;proof["processExitCode"]=exited?child.exitCode():-1;closeProofs.append(proof);report["closeLifecycle"]=closeProofs;
        if(!exited||child.exitStatus()!=QProcess::NormalExit||child.exitCode()!=0||proof.value("timedOut").toBool()||!proof.value("aboutToQuit").toBool()||!proof.value("playerStopped").toBool())return finish("Isolated application close lifecycle failed: "+QString::fromUtf8(QJsonDocument(proof).toJson(QJsonDocument::Compact)),74);
    }
    report["normalCloseLifecycle"]=true;
    if(!qmlErrors.isEmpty())return finish("Player QML reported runtime errors",29);
    report["passed"]=true;return finish({},0);
}

#include "ui_smoke.moc"
