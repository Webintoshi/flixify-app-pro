#include "repository.h"
#include "provider_access.h"
#include <utility>
#include "device_login_policy.h"
#include "trial_countdown_policy.h"
#include <QGuiApplication>
#include <QElapsedTimer>
#include <QImageReader>
#include <QImage>
#include <QBuffer>
#include <QUuid>
#include "catalog.h"
#include "session_store.h"
#include "analytics.h"
#include "playback_analytics.h"
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QJsonDocument>
#include <QJsonObject>
#include <QJsonArray>
#include <QTimer>
#include <QStandardPaths>
#include <QDesktopServices>
#include <QPointer>
#include <QDateTime>
#include <QRegularExpression>
#include <QFileInfo>
#include <QSettings>
#include <QFutureWatcher>
#include <QtConcurrent/QtConcurrentRun>
#include <stdexcept>
#include <algorithm>
#include <cmath>
#include <chrono>

namespace {
using Reply = std::function<void(int,QJsonDocument)>;
using Done = std::function<void(bool)>;
QString defaultStorage(){return QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation);}
qint64 date(const QJsonValue &v){if(!v.isString()||v.toString().size()>64)return 0;auto d=QDateTime::fromString(v.toString(),Qt::ISODateWithMs);if(!d.isValid())d=QDateTime::fromString(v.toString(),Qt::ISODate);return d.isValid()?d.toMSecsSinceEpoch():0;}
bool secret(const QJsonValue &v,int max){return v.isString()&&!v.toString().isEmpty()&&v.toString().size()<=max&&!v.toString().contains(QRegularExpression("[\\x00-\\x1f\\x7f]"));}
bool loopback(const QUrl &u){return (u.host()=="127.0.0.1"||u.host()=="::1"||u.host()=="localhost")&&(u.scheme()=="http"||u.scheme()=="https");}
bool jsonBounded(const QJsonDocument &doc){if(doc.isNull())return false;qsizetype nodes=0;std::function<bool(const QJsonValue&,int)> visit=[&](const QJsonValue &v,int depth){if(++nodes>1000000||depth>32)return false;if(v.isString())return v.toString().size()<=1048576;if(v.isArray()){auto a=v.toArray();if(a.size()>50000)return false;for(const auto&c:a)if(!visit(c,depth+1))return false;}if(v.isObject()){auto o=v.toObject();if(o.size()>50000)return false;for(auto i=o.begin();i!=o.end();++i)if(i.key().size()>1024||!visit(i.value(),depth+1))return false;}return true;};return visit(doc.isArray()?QJsonValue(doc.array()):QJsonValue(doc.object()),0);}
class StrictJson {
    const QByteArray &bytes;qsizetype offset=0,nodes=0;
    void whitespace(){while(offset<bytes.size()&&(bytes[offset]==' '||bytes[offset]=='\t'||bytes[offset]=='\r'||bytes[offset]=='\n'))offset++;}
    bool character(char c){whitespace();if(offset>=bytes.size()||bytes[offset]!=c)return false;offset++;return true;}
    bool string(QString *decoded=nullptr){whitespace();if(offset>=bytes.size()||bytes[offset]!='"')return false;auto start=offset++;bool closed=false;while(offset<bytes.size()){auto c=bytes[offset++];if(c=='"'){closed=true;break;}if(static_cast<unsigned char>(c)<0x20)return false;if(c=='\\'){if(offset>=bytes.size())return false;offset++;}}if(!closed)return false;if(decoded){auto wrapped=QByteArray("[")+bytes.mid(start,offset-start)+']';auto doc=QJsonDocument::fromJson(wrapped);if(!doc.isArray()||doc.array().size()!=1||!doc.array().first().isString())return false;*decoded=doc.array().first().toString();if(decoded->size()>1024)return false;}return true;}
    bool value(int depth){whitespace();if(depth>32||++nodes>1000000||offset>=bytes.size())return false;char c=bytes[offset];
        if(c=='{'){offset++;whitespace();if(offset<bytes.size()&&bytes[offset]=='}'){offset++;return true;}QSet<QString> keys;for(int count=0;count<50000;count++){QString key;if(!string(&key)||keys.contains(key)||!character(':'))return false;keys.insert(key);if(!value(depth+1))return false;whitespace();if(offset>=bytes.size())return false;if(bytes[offset]=='}'){offset++;return true;}if(!character(','))return false;}return false;}
        if(c=='['){offset++;whitespace();if(offset<bytes.size()&&bytes[offset]==']'){offset++;return true;}for(int count=0;count<50000;count++){if(!value(depth+1))return false;whitespace();if(offset>=bytes.size())return false;if(bytes[offset]==']'){offset++;return true;}if(!character(','))return false;}return false;}
        if(c=='"')return string();auto start=offset;while(offset<bytes.size()&&bytes[offset]!=','&&bytes[offset]!=']'&&bytes[offset]!='}'&&bytes[offset]!=' '&&bytes[offset]!='\n'&&bytes[offset]!='\r'&&bytes[offset]!='\t')offset++;return offset>start;
    }
public:
    explicit StrictJson(const QByteArray &data):bytes(data){}
    bool valid(){if(!value(0))return false;whitespace();return offset==bytes.size();}
};
StoredSession tokens(const QJsonObject &r){auto user=r["user"].toObject();StoredSession s{r["accessToken"].toString(),r["refreshToken"].toString(),user["id"].toString(),Catalog::clean(user["codeSuffix"],16).right(4)};return s.valid()?s:StoredSession{};}
}
class DesktopRepository::Private {
public:
    DesktopRepository *q;RepositoryOptions options;QNetworkAccessManager network;SessionStore vault;MetadataStore cache;QTimer expiryTimer,refreshTimer,trialTimer;
    TrialCountdownClock trialClock;
    std::unique_ptr<DesktopAnalytics> analytics;
    quint64 analyticsEpoch=1;
    bool searchMeasurementPending=false;
    quint64 searchAnalyticsEpoch=0;
    QString analyticsScreen;
    bool analyticsPlayerVisible=false;
    quint64 analyticsPendingAttempt=0,analyticsPendingEpoch=0;
    QHash<QString,quint64> catalogAnalyticsEpoch;
    QString pairRequestID, pairProof, pairCode, pairQr, pairState;
    quint64 pairEpoch=0;
    bool pairAdopted=false;
    quint64 emailEpoch=0;
    QPointer<QNetworkReply> emailReply;
    QElapsedTimer emailClock;
    QTimer emailTimer;
    QString emailChallenge, emailSecret, emailInstallation, emailMask;
    int emailLifetime=0, emailCooldown=0, resendRemaining=0;
    int pairRemaining=180, pairInterval=2, pairAckAttempts=0;
    QElapsedTimer pairClock;
    qint64 pairStartedAt=0;
    QTimer pairPollTimer, pairCountdownTimer, pairAckTimer;
    QPointer<QNetworkReply> pairReply;
    StoredSession session;QString providerOrigin,username,password,version,policyRevision;QSet<QString> excluded;QString currentScope;quint64 authGeneration=0,sourceGeneration=0;QSet<QNetworkReply*> replies;QHash<QNetworkReply*,QString> replyScopes;
    bool boot=true,working=false,detailLoading=false,moreLoading=false,sound=true,rotating=false,refreshing=false;int visible=96,revision=0;QString failure,currentRoute="home",searchQuery,selectedCategory,selectedCountry;QVariantMap currentAccount,currentHero,detail,offer;QVariantList visibleItems,currentShelves,currentCategories,currentCountries,favoriteItems,epgRows,filtered;QHash<QString,QVariantList> catalogs;QHash<QString,QHash<QString,int>> catalogIndices;QHash<QString,qint64> catalogSaved;QHash<QString,QVariantMap> details;QHash<QString,qint64> detailSaved;QSet<QString> detailRefreshing;bool bypassDetailDisk=false;QHash<QString,QString> liveAliases;QHash<QString,QList<Done>> catalogFlights;QSet<QString> diskChecked;QHash<QString,QVariantMap> references;QSet<QString> watched,watchedWrites;QList<Done> rotationWaiters;QString libraryScope;qint64 deadline=0;int playbackSerial=0;quint64 viewGeneration=0,accountFlight=0,rotationTicket=0,detailSelection=0,epgSelection=0,detailEpoch=0;QTimer queryTimer;
    int rowCount=0,browseRevision=0;
    quint64 quickTicket=0;
    QVariantList quickResults,currentHeroes;
    QString programmeStatus="idle";
    bool progressChanged=false;
    Private(DesktopRepository *owner,RepositoryOptions o):q(owner),options(std::move(o)),network(owner),vault(options.storageDirectory.isEmpty()?defaultStorage():options.storageDirectory,options.allowLoopbackForTests),cache(options.storageDirectory.isEmpty()?defaultStorage():options.storageDirectory){
        QSettings preferences((options.storageDirectory.isEmpty()?defaultStorage():options.storageDirectory)+"/preferences.ini",QSettings::IniFormat);sound=preferences.value("posterSoundEnabled",true).toBool();
        if(!options.now)options.now=[] {return QDateTime::currentMSecsSinceEpoch();};
        if(!options.analyticsClock)options.analyticsClock=&PlaybackAnalytics::monotonicNow;
        if(!options.trialCountdownClock)options.trialCountdownClock=[] {return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();};
        if(!(options.apiBase.scheme()=="https"&&options.apiBase.host()=="api.flixify.vip"&&options.apiBase.userInfo().isEmpty()&&options.apiBase.path().isEmpty()&&!options.apiBase.hasQuery()&&!options.apiBase.hasFragment())&&!(options.allowLoopbackForTests&&loopback(options.apiBase)))options.apiBase=QUrl("https://api.flixify.vip");
        analytics=std::make_unique<DesktopAnalytics>(AnalyticsOptions{options.apiBase,(options.storageDirectory.isEmpty()?defaultStorage():options.storageDirectory)+"/analytics.ini",options.allowLoopbackForTests},owner);
        QObject::connect(analytics.get(),&DesktopAnalytics::stateChanged,q,[this]{const auto ticket=analyticsEpoch;QTimer::singleShot(0,q,[this,ticket]{if(ticket==analyticsEpoch)screen(analyticsPlayerVisible?"player":currentRoute);});emit q->stateChanged();});
        QTimer::singleShot(0,q,[this]{analytics->reloadConfiguration();});
        pairPollTimer.setSingleShot(true);
        pairPollTimer.setTimerType(Qt::PreciseTimer);
        pairAckTimer.setSingleShot(true);
        QObject::connect(&pairPollTimer,&QTimer::timeout,q,[this]{pollPairing();});
        QObject::connect(&pairAckTimer,&QTimer::timeout,q,[this]{ackPairing();});
        QObject::connect(&pairCountdownTimer,&QTimer::timeout,q,[this]{
            if(pairAdopted||pairRequestID.isEmpty())return;
            pairRemaining=DeviceLoginLifetime::remaining(pairElapsed());
            if(!DeviceLoginLifetime::canPoll(pairElapsed())){cancelPairing();pairState="expired";}
            changed();
        });
        pairCountdownTimer.setInterval(250);
        emailTimer.setInterval(1000);
        QObject::connect(&emailTimer,&QTimer::timeout,q,[this] {
            if (emailChallenge.isEmpty()) return;
            if (emailExpired() && !emailReply) {
                clearEmailChallenge();
                fail(QString::fromUtf8("Kodun süresi doldu. Yeni bir kod iste."));
                return;
            }
            const int remaining=qMax(0,emailCooldown-int(emailClock.elapsed()/1000));
            if (remaining!=resendRemaining) {resendRemaining=remaining;changed();}
        });
        if(auto *application=qobject_cast<QGuiApplication*>(QCoreApplication::instance()))
            QObject::connect(application, &QGuiApplication::applicationStateChanged, q, [this](Qt::ApplicationState state) {
                if (state != Qt::ApplicationActive && !pairAdopted) {
                    cancelPairing();
                    changed();
                } else if (state == Qt::ApplicationActive && session.valid() && !refreshing && !working &&
                           pairState != "bootstrap_error") {
                    refreshAccount(false);
                }
            });
        queryTimer.setSingleShot(true);queryTimer.setInterval(90);QObject::connect(&queryTimer,&QTimer::timeout,q,[this]{rebuild();});
        QObject::connect(&expiryTimer,&QTimer::timeout,q,[this]{if(deadline&&deadline<=now())revoke();});expiryTimer.start(250);
        QObject::connect(&refreshTimer,&QTimer::timeout,q,[this]{if(session.valid()&&!refreshing&&!working)refreshAccount(false);});refreshTimer.start(60000);
        trialTimer.setInterval(1000);
        QObject::connect(&trialTimer,&QTimer::timeout,q,[this]{if(trialClock.status(trialNow())!=TrialCountdownClock::Status::Active)trialTimer.stop();emit q->trialCountdownChanged();});
    }
    void pairingRequest(QString path,QJsonObject body,quint64 epoch,Reply callback){
        QNetworkRequest request(options.apiBase.resolved(QUrl(path)));
        request.setRawHeader("X-Flixify-Client-Runtime","windows");
        request.setTransferTimeout(15000);request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);
        request.setHeader(QNetworkRequest::ContentTypeHeader,"application/json");request.setRawHeader("Accept","application/json");
        const bool email=path.startsWith("/auth/email/");
        auto *reply=network.post(request,QJsonDocument(body).toJson(QJsonDocument::Compact));
        if (email) emailReply=reply; else pairReply=reply;
        reply->setReadBufferSize(64*1024);
        auto bytes=std::make_shared<QByteArray>();
        QObject::connect(reply,&QNetworkReply::readyRead,q,[reply,bytes]{*bytes+=reply->readAll();if(bytes->size()>512*1024)reply->abort();});
        QObject::connect(reply,&QNetworkReply::finished,q,[this,reply,bytes,epoch,callback,email]{
            if(reply->isOpen())*bytes+=reply->readAll();const auto status=reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
            const bool valid=bytes->size()<=512*1024&&(reply->error()==QNetworkReply::NoError||status>=400);
            reply->deleteLater();if(pairReply==reply)pairReply=nullptr;
            if(emailReply==reply)emailReply=nullptr;
            if(epoch!=(email?emailEpoch:pairEpoch)){bytes->fill('\0');return;}
            QJsonDocument doc;if(valid&&StrictJson(*bytes).valid())doc=QJsonDocument::fromJson(*bytes);bytes->fill('\0');
            callback(valid?status:0,jsonBounded(doc)?doc:QJsonDocument{});
        });
    }
    bool emailExpired() const {
        return !emailChallenge.isEmpty() && emailClock.hasExpired(emailLifetime*1000);
    }
    void clearEmailChallenge(){
        emailTimer.stop();
        emailChallenge.clear(); emailSecret.clear(); emailInstallation.clear(); emailMask.clear();
        emailLifetime=emailCooldown=resendRemaining=0;
    }
    void cancelEmail(){
        ++emailEpoch;
        if (auto *reply=emailReply.data()) {
            emailReply=nullptr;
            reply->abort();
        }
        clearEmailChallenge();
    }
    void emailError(int status,const QJsonObject &raw){
        const auto reason=raw["reason"].toString();
        if (reason=="registration_required" || raw.contains("registrationRequired")) {
            clearEmailChallenge();
            fail(QString::fromUtf8("Bu e-posta ile giriş yapmak için önce bir hesap oluştur."));
        } else if (reason=="invalid_credentials") fail(QString::fromUtf8("E-posta adresi veya şifre hatalı."));
        else if (reason=="invalid_or_expired") fail(QString::fromUtf8("Kod hatalı veya süresi dolmuş. Kodu kontrol et ya da yeni kod iste."));
        else if (reason=="invalid_email") fail(QString::fromUtf8("E-posta adresini kontrol et."));
        else if (reason=="account_unavailable") fail(QString::fromUtf8("Bu hesapla giriş yapılamıyor. Lütfen destek ekibine ulaş."));
        else if (reason=="delivery_unavailable") fail(QString::fromUtf8("Kod gönderilemedi. Biraz sonra tekrar dene."));
        else if (status==429 || reason=="resend_cooldown" || reason=="rate_limited") {
            const int seconds=qBound(0,raw["retryAfterSeconds"].toInt(),86400);
            fail(seconds ? QString::fromUtf8("%1 saniye sonra tekrar dene.").arg(seconds)
                         : QString::fromUtf8("Çok fazla deneme yapıldı. Biraz sonra tekrar dene."));
        } else if (!status) fail();
        else fail(QString::fromUtf8("E-posta ile giriş tamamlanamadı. Tekrar dene veya QR kodunu kullan."));
    }
    void postEmail(const QString &path,const QJsonObject &body,const QString &installation={}){
        cancelPairing();
        failure.clear();
        const auto epoch=++emailEpoch,auth=authGeneration;
        pairingRequest(path,body,epoch,[this,auth,installation](int status,QJsonDocument doc){
            if (auth!=authGeneration || session.valid()) return;
            const auto raw=doc.object();
            if (status!=200 || raw.contains("registrationRequired") || raw.contains("reason")) {
                emailError(status,raw);
                return;
            }
            if (!installation.isEmpty()) {
                const auto id=raw["challengeId"].toString(),secret=raw["challengeSecret"].toString();
                const auto mask=raw["maskedEmail"].toString();
                const int lifetime=raw["expiresInSeconds"].toInt(-1),cooldown=raw["resendAfterSeconds"].toInt(-1);
                if (raw["delivery"].toString()!="accepted" || id.size()!=36 || QUuid(id).isNull() ||
                    !QRegularExpression("^[A-Za-z0-9_-]{43}\\z").match(secret).hasMatch() ||
                    mask.size()>254 || !mask.contains('@') || mask.contains(QRegularExpression("[\\s<>]")) ||
                    lifetime<1 || lifetime>900 || cooldown<0 || cooldown>lifetime) {
                    fail(QString::fromUtf8("Kod isteği doğrulanamadı. Tekrar dene."));
                    return;
                }
                emailInstallation=installation; emailChallenge=id; emailSecret=secret; emailMask=mask;
                emailLifetime=lifetime; emailCooldown=resendRemaining=cooldown;
                emailClock.start(); emailTimer.start();
                changed();
                return;
            }
            const auto incoming=tokens(raw);
            if (!incoming.valid()) {fail();return;}
            clearEmailChallenge();
            if (!vault.save(incoming)) {
                fail(QString::fromUtf8("Oturum güvenli şekilde kaydedilemedi. Tekrar giriş yap."));
                return;
            }
            session=incoming; pairAdopted=true; pairState="authorized";
            const auto bootstrap=pairEpoch;
            refreshAccount(true,[this,bootstrap](bool ok){
                if (bootstrap==pairEpoch && pairAdopted) {pairState=ok?"complete":"bootstrap_error";changed();}
            });
            changed();
        });
        changed();
    }
    void beginEmail(QString email,const QString *loginPassword){
        if (session.valid() || working || emailReply) return;
        email=email.trimmed();
        if (email.toUtf8().size()>254 || !QRegularExpression("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\z").match(email).hasMatch()) {
            fail(QString::fromUtf8("Geçerli bir e-posta adresi gir."));
            return;
        }
        QJsonObject body{{"email",email},{"deviceName","Flixify Windows"}};
        if (loginPassword) {
            if (loginPassword->isEmpty() || loginPassword->size()>128) {fail(QString::fromUtf8("Şifreni kontrol et."));return;}
            clearEmailChallenge();
            body["password"]=*loginPassword;
            postEmail("/auth/email/password-login",body);
        } else {
            if (resendRemaining>0 && !emailExpired()) return;
            const auto installation=vault.installationID();
            if (installation.isEmpty()) {fail(QString::fromUtf8("Cihaz kimliği kaydedilemedi."));return;}
            body["installationId"]=installation; body["intent"]="login"; body["platform"]="windows";
            postEmail("/auth/email/request",body,installation);
        }
    }
    void verifyEmail(const QString &code){
        if (session.valid() || working || emailReply) return;
        if (emailChallenge.isEmpty() || emailExpired()) {
            clearEmailChallenge();
            fail(QString::fromUtf8("Yeni bir doğrulama kodu iste."));
            return;
        }
        if (!QRegularExpression("^[0-9]{6}\\z").match(code).hasMatch()) {
            fail(QString::fromUtf8("E-postana gelen 6 haneli kodu gir."));
            return;
        }
        postEmail("/auth/email/verify",{{"challengeId",emailChallenge},{"challengeSecret",emailSecret},
                                      {"code",code},{"installationId",emailInstallation}});
    }
    void abandonProof(QString id,QString proof){
        if(id.isEmpty()||proof.isEmpty())return;
        QNetworkRequest request(options.apiBase.resolved(QUrl("/auth/device/cancel")));request.setTransferTimeout(5000);
        request.setRawHeader("X-Flixify-Client-Runtime","windows");
        request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);request.setHeader(QNetworkRequest::ContentTypeHeader,"application/json");
        auto *reply=network.post(request,QJsonDocument(QJsonObject{{"requestId",id},{"deviceSecret",proof}}).toJson(QJsonDocument::Compact));
        reply->setReadBufferSize(1024);QObject::connect(reply,&QNetworkReply::readyRead,reply,[reply]{reply->readAll();});QObject::connect(reply,&QNetworkReply::finished,reply,&QObject::deleteLater);
    }
    void cancelPairing(bool force=false){
        if(pairAdopted&&!force){pairCode.clear();pairQr.clear();return;}
        const auto id=pairRequestID,proof=pairProof;const bool adopted=pairAdopted;
        ++pairEpoch;pairPollTimer.stop();pairCountdownTimer.stop();pairAckTimer.stop();
        if(pairReply){auto reply=pairReply;pairReply=nullptr;reply->abort();}
        pairRequestID.clear();pairProof.clear();pairCode.clear();pairQr.clear();pairState.clear();pairAdopted=false;pairRemaining=180;pairAckAttempts=0;
        if(!adopted||force)abandonProof(id,proof);
    }
    QJsonObject pairingBody() const {return {{"requestId",pairRequestID},{"deviceSecret",pairProof}};}
    qint64 pairElapsed() const {return options.deviceLoginClock?options.deviceLoginClock()-pairStartedAt:pairClock.elapsed();}
    void pairingError(){
        cancelPairing();
        pairState = "error";
        fail(QString::fromUtf8("Giriş bağlantısı kurulamadı. Yeniden dene."));
    }
    bool pairingIsActive() const {
        return !qobject_cast<QGuiApplication *>(QCoreApplication::instance()) ||
               QGuiApplication::applicationState() == Qt::ApplicationActive;
    }
    void beginPairing(){
        if(session.valid() || working)return;
        if(pairState=="error") failure.clear();
        cancelEmail();
        cancelPairing();
        if(!pairingIsActive()){cancelPairing();pairState="paused";changed();return;}
        pairState="starting";const auto epoch=pairEpoch,auth=authGeneration;
        QJsonObject body{{"platform","windows"},{"deviceName","Flixify Windows"}};const auto installation=vault.installationID();if(!installation.isEmpty())body["installationId"]=installation;
        changed();pairingRequest("/auth/device/start",body,epoch,[this,epoch,auth](int status,QJsonDocument doc){
            if(epoch!=pairEpoch||auth!=authGeneration||session.valid())return;
            if(!pairingIsActive()){cancelPairing();pairState="paused";changed();return;}
            const auto raw=doc.object();const auto id=raw["requestId"].toString(),proof=raw["deviceSecret"].toString();
            if(status!=200||QUuid(id).isNull()||!QRegularExpression("^[A-Za-z0-9_-]{43}$").match(proof).hasMatch()){pairingError();return;}
            pairRequestID=id;pairProof=proof;
            const auto code=raw["userCode"].toString(),encoded=raw["qrPngBase64"].toString();
            if(!QRegularExpression("^[A-HJ-NP-Z]{4}-[A-HJ-NP-Z]{4}$").match(code).hasMatch()||raw["verificationUri"].toString()!="https://flixify.vip/cihaz"||raw["verificationUriComplete"].toString()!="https://flixify.vip/cihaz?code="+code||encoded.size()>350000||raw["expiresInSeconds"].toInt()!=180||!date(raw["expiresAt"])||raw["intervalSeconds"].toInt()<2||raw["intervalSeconds"].toInt()>60){pairingError();return;}
            auto decoded=QByteArray::fromBase64Encoding(encoded.toLatin1(),QByteArray::AbortOnBase64DecodingErrors);
            if(!decoded||decoded.decoded.size()>256*1024||!decoded.decoded.startsWith(QByteArray::fromHex("89504e470d0a1a0a"))){pairingError();return;}
            QBuffer buffer(&decoded.decoded);buffer.open(QIODevice::ReadOnly);QImageReader reader(&buffer,"PNG");const auto size=reader.size();
            if(size.width()<=0||size.width()>1024||size.width()!=size.height()||reader.read().isNull()){pairingError();return;}
            pairCode=code;pairQr="data:image/png;base64,"+QString::fromLatin1(decoded.decoded.toBase64());pairState="pending";
            pairClock.start();pairStartedAt=options.deviceLoginClock?options.deviceLoginClock():0;pairRemaining=180;pairInterval=raw["intervalSeconds"].toInt();pairCountdownTimer.start();pairPollTimer.start(pairInterval*1000);
            changed();
        });
    }
    void pollPairing(){
        if(!pairingIsActive()){cancelPairing();pairState="paused";changed();return;}
        if(pairAdopted||pairRequestID.isEmpty()||pairReply||session.valid())return;
        if(!DeviceLoginLifetime::canPoll(pairElapsed())){cancelPairing();pairState="expired";changed();return;}
        const auto epoch=pairEpoch,auth=authGeneration;
        pairingRequest("/auth/device/token",pairingBody(),epoch,[this,epoch,auth](int status,QJsonDocument doc){
            if(epoch!=pairEpoch||auth!=authGeneration||session.valid()||pairAdopted)return;
            if(status==0||status==429||status>=500){pairInterval=qMin(60,pairInterval+5);pairState="retrying";pairPollTimer.start(pairInterval*1000);changed();return;}
            if(status!=200){pairingError();return;}
            auto raw=doc.object();const auto state=raw["status"].toString();
            if(raw.contains("intervalSeconds"))pairInterval=qBound(2,raw["intervalSeconds"].toInt(),60);
            else if(state=="slow_down")pairInterval=qMin(60,pairInterval+5);
            if(state=="authorized"){
                const auto incoming=tokens(raw["session"].toObject());if(!incoming.valid()){pairingError();return;}
                if(!pairingIsActive()){cancelPairing();pairState="paused";changed();return;}
                // The synchronous secure save is adjacent to the activity/current-attempt fence.
                if(epoch!=pairEpoch||auth!=authGeneration||session.valid()||pairAdopted)return;
                if(!DeviceLoginLifetime::canPoll(pairElapsed())){cancelPairing();pairState="expired";changed();return;}
                if(!vault.save(incoming)){pairingError();return;}
                session=incoming;pairAdopted=true;pairState="authorized";pairCode.clear();pairQr.clear();pairPollTimer.stop();pairCountdownTimer.stop();
                ackPairing();refreshAccount(true,[this,epoch](bool ok){if(epoch==pairEpoch&&pairAdopted){pairState=ok?"complete":"bootstrap_error";changed();}});changed();return;
            }
            if(raw.contains("session")){pairingError();return;}
            if(QStringList{"denied","cancelled","expired","complete"}.contains(state)){
                pairPollTimer.stop();pairCountdownTimer.stop();pairRequestID.clear();pairProof.clear();pairCode.clear();pairQr.clear();pairState=state;changed();return;
            }
            if(state!="pending"&&state!="slow_down"){pairingError();return;}
            pairState=pairRemaining==0?"delivery":"pending";pairPollTimer.start(pairInterval*1000);changed();
        });
    }
    void ackPairing(){
        if(!pairAdopted||!session.valid()||pairRequestID.isEmpty()||pairReply)return;
        const auto epoch=pairEpoch;++pairAckAttempts;
        pairingRequest("/auth/device/ack",pairingBody(),epoch,[this,epoch](int status,QJsonDocument doc){
            if(epoch!=pairEpoch||!pairAdopted)return;
            if(status==200&&doc.object()["status"].toString()=="complete"){pairRequestID.clear();pairProof.clear();return;}
            if(pairAckAttempts<5)pairAckTimer.start(qMin(30000,2000*pairAckAttempts));
        });
    }
    qint64 now()const{return options.now();}
    qint64 trialNow()const{return options.trialCountdownClock();}
    void clearTrialCountdown(){trialTimer.stop();trialClock.clear();emit q->trialCountdownChanged();}
    void installTrialCountdown(const QJsonValue &value){
        if(!value.isObject()){clearTrialCountdown();return;}
        const auto raw=value.toObject();const auto status=raw["status"].toString();
        using Status=TrialCountdownClock::Status;
        Status state=Status::None;
        if(status=="pending")state=Status::Pending;else if(status=="active")state=Status::Active;else if(status=="expired")state=Status::Expired;else if(status=="unavailable")state=Status::Unavailable;
        trialClock.install(state,date(raw["serverNow"]),date(raw["endsAt"]),trialNow());
        if(trialClock.status(trialNow())==Status::Active)trialTimer.start();else trialTimer.stop();
        emit q->trialCountdownChanged();
    }
    void analyticsSession(){analytics->setSession(session.accessToken,session.accountID);}
    void screen(QString name){if(!session.valid()||!analytics->available()||analytics->choice()!="accepted"||name==analyticsScreen)return;analyticsScreen=name;analytics->record("app_screen_view",{{"screen_name",name}});}
    void changed(){emit q->stateChanged();}
    void fail(QString text=QString::fromUtf8("Bağlantı tamamlanamadı. Lütfen yeniden dene.")){failure=std::move(text);changed();}
    void abort(){auto old=replies;replies.clear();for(auto *reply:old)reply->abort();}
    void clearSource(){failPlaybackMeasurement(analyticsPendingAttempt,analyticsPendingEpoch,"source_unavailable");auto staleScope=currentScope;sourceGeneration++;viewGeneration++;detailSelection++;epgSelection++;detailLoading=false;currentScope.clear();working=false;auto scoped=replyScopes;for(auto it=scoped.begin();it!=scoped.end();++it)if(it.value()==staleScope)it.key()->abort();providerOrigin.clear();username.clear();password.clear();version.clear();excluded.clear();policyRevision.clear();deadline=0;catalogs.clear();catalogIndices.clear();catalogSaved.clear();catalogFlights.clear();diskChecked.clear();details.clear();detailSaved.clear();detailRefreshing.clear();bypassDetailDisk=false;detailEpoch++;liveAliases.clear();references.clear();watched.clear();watchedWrites.clear();favoriteItems.clear();libraryScope.clear();detail.clear();epgRows.clear();resetBrowse();progressChanged=false;revision++;playbackSerial++;emit q->sourceChanged();}
    void revoke(){if(currentScope.isEmpty()&&deadline==0)return;clearSource();currentAccount["canPlay"]=false;currentAccount["expiresAt"]=qint64(0);currentAccount["message"]=QString::fromUtf8("Aktif izleme erişimin bulunmuyor.");emit q->accessRevoked();changed();}
    bool sourceValid(const QString &scope,quint64 generation){if(deadline&&deadline<=now()){revoke();return false;}return session.valid()&&!scope.isEmpty()&&scope==currentScope&&generation==sourceGeneration&&deadline>now();}
    bool boundProvider() const {
        return providerOrigin == ProviderAccess::boundOrigin ||
               (options.allowLoopbackForTests && options.boundProviderForTests && loopback(QUrl(providerOrigin)));
    }

    void request(QUrl url,QByteArray method,QJsonObject body,QString token,Reply callback,
                 QString requestScope={},bool catalogRequest=false,std::shared_ptr<qsizetype> byteBudget={}){
        const auto auth=authGeneration;
        const bool secure = url.scheme()=="https" || (options.allowLoopbackForTests && loopback(url));
        const bool allowed = catalogRequest
            ? (secure || providerOrigin == ProviderAccess::boundOrigin) &&
              !requestScope.isEmpty() && currentScope == requestScope && method == "GET" &&
              token.isEmpty() && body.isEmpty() && ProviderAccess::sameOrigin(url, QUrl(providerOrigin)) &&
              url.path(QUrl::FullyEncoded)=="/player_api.php" && url.hasQuery()
            : secure && ProviderAccess::sameOrigin(url, options.apiBase);
        if(!allowed || url.hasFragment() || url.toString().contains('\\')){callback(0,{});return;}
        QNetworkRequest req(url);
        req.setTransferTimeout(20000);
        req.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);
        req.setRawHeader("Accept","application/json");
        req.setRawHeader("User-Agent","Flixify-Windows/1");
        if(catalogRequest){
            req.setAttribute(QNetworkRequest::CookieLoadControlAttribute, QNetworkRequest::Manual);
            req.setAttribute(QNetworkRequest::CookieSaveControlAttribute, QNetworkRequest::Manual);
            req.setAttribute(QNetworkRequest::AuthenticationReuseAttribute, QNetworkRequest::Manual);
        } else {
            req.setRawHeader("X-Flixify-Client-Runtime","windows");
            if(!token.isEmpty())req.setRawHeader("Authorization","Bearer "+token.toUtf8());
        }
        QByteArray bytes;if(method!="GET"){req.setHeader(QNetworkRequest::ContentTypeHeader,"application/json");bytes=QJsonDocument(body).toJson(QJsonDocument::Compact);}auto *reply=network.sendCustomRequest(req,method,bytes);reply->setReadBufferSize(128*1024);QTimer::singleShot(60000,reply,[reply]{if(!reply->isFinished())reply->abort();});replies.insert(reply);if(!requestScope.isEmpty())replyScopes[reply]=requestScope;
        auto buffer=std::make_shared<QByteArray>();QObject::connect(reply,&QNetworkReply::readyRead,q,[reply,buffer]{*buffer+=reply->readAll();if(buffer->size()>20*1024*1024)reply->abort();});
        QObject::connect(reply,&QNetworkReply::finished,q,[this,reply,auth,buffer,byteBudget,callback=std::move(callback)]{replies.remove(reply);replyScopes.remove(reply);if(reply->isOpen())*buffer+=reply->readAll();auto status=reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();bool ok=reply->error()==QNetworkReply::NoError||status>=400;reply->deleteLater();if(auth!=authGeneration)return;if(!ok||buffer->size()>20*1024*1024||(byteBudget && (*byteBudget -= buffer->size()) < 0)){buffer->fill('\0');callback(ok?status:0,{});return;}
            auto *watcher=new QFutureWatcher<QJsonDocument>(q);QObject::connect(watcher,&QFutureWatcher<QJsonDocument>::finished,q,[this,watcher,auth,status,callback]{auto doc=watcher->result();watcher->deleteLater();if(auth==authGeneration)callback(status,doc);});
            auto payload=std::move(*buffer);watcher->setFuture(QtConcurrent::run([payload=std::move(payload)]() mutable {QJsonDocument doc;if(StrictJson(payload).valid())doc=QJsonDocument::fromJson(payload);payload.fill('\0');if(!jsonBounded(doc))doc={};return doc;}));});
    }
    bool apiContextValid(quint64 auth,quint64 generation,const QString &scope) const {
        return auth==authGeneration&&generation==sourceGeneration&&scope==currentScope&&session.valid();
    }
    void rotate(Done done){
        rotationWaiters.append(std::move(done));if(rotating)return;rotating=true;
        const auto auth=authGeneration,ticket=++rotationTicket;auto before=session;
        request(options.apiBase.resolved(QUrl("/auth/refresh")),"POST",{{"refreshToken",before.refreshToken}},{},[this,before,auth,ticket](int status,QJsonDocument doc){
            if(ticket!=rotationTicket||auth!=authGeneration||!session.valid()||session.accountID!=before.accountID||session.refreshToken!=before.refreshToken)return;
            auto replacement=tokens(doc.object());bool ok=status==200&&replacement.valid()&&replacement.accountID==before.accountID&&session.refreshToken==before.refreshToken&&vault.save(replacement);
            if(ok){session=replacement;analyticsSession();}rotating=false;auto callbacks=std::move(rotationWaiters);rotationWaiters.clear();
            if(status==401||status==403){failPlaybackMeasurement(analyticsPendingAttempt,analyticsPendingEpoch,"access_denied");q->logout();return;}for(const auto &callback:callbacks)callback(ok);
        });
    }
    void api(QString path,QByteArray method,QJsonObject body,Reply callback,bool retried=false){
        if(!session.valid()){callback(401,{});return;}
        const auto auth=authGeneration,generation=sourceGeneration;const auto scope=currentScope,access=session.accessToken;
        request(options.apiBase.resolved(QUrl(path)),method,body,access,[this,path,method,body,callback=std::move(callback),retried,auth,generation,scope,access](int status,QJsonDocument doc){
            if(!apiContextValid(auth,generation,scope))return;
            if(status==401&&session.accessToken!=access){
                if(!retried)api(path,method,body,callback,true);else callback(0,{});
                return;
            }
            if(status==401&&!retried){
                rotate([this,path,method,body,callback,auth,generation,scope](bool ok){
                    if(!apiContextValid(auth,generation,scope))return;
                    if(ok)api(path,method,body,callback,true);else callback(0,{});
                });return;
            }
            if(status==401){failPlaybackMeasurement(analyticsPendingAttempt,analyticsPendingEpoch,"access_denied");q->logout();return;}if(status==403)revoke();callback(status,doc);
        },scope);
    }
    bool installProvider(const QJsonObject &raw){auto incomingAccount=raw["accountId"].toString(),incomingVersion=raw["sourceVersion"].toString(),origin=raw["providerOrigin"].toString();QUrl url(origin,QUrl::StrictMode);auto expiry=date(raw["expiresAt"]);bool allowed=origin==ProviderAccess::boundOrigin||url.scheme()=="https"||(options.allowLoopbackForTests&&loopback(url));bool canonical=origin==url.scheme()+"://"+url.host().toLower()+(url.port()>0?":"+QString::number(url.port()):QString());
        bool invalid=incomingAccount!=session.accountID||!secret(raw["accountId"],256)||incomingAccount.contains(':')||!QRegularExpression("^[A-Za-z0-9_-]{1,128}$").match(incomingVersion).hasMatch()||!secret(raw["username"],256)||!secret(raw["password"],2048)||!allowed||url.host().isEmpty()||!url.userInfo().isEmpty()||!url.path().isEmpty()||url.hasQuery()||url.hasFragment()||origin.contains('\\')||!canonical||expiry<=now()||raw["moviePolicy"].toString()!="general-audience-only";if(invalid)return false;
        bool identity=currentScope==incomingAccount+':'+incomingVersion&&providerOrigin==origin&&username==raw["username"].toString()&&password==raw["password"].toString();
        const auto policy=raw["livePolicy"].toObject();QSet<QString> ids;QString rev=policy["revision"].toString();if(!policy.isEmpty()){if(!QRegularExpression("^[a-f0-9]{64}$").match(rev).hasMatch()||!policy["excludedIds"].isArray()||policy["excludedIds"].toArray().size()>50000)return false;for(const auto &v:policy["excludedIds"].toArray()){auto i=Catalog::id(v);if(i.isEmpty())return false;ids.insert(i);}}
        if(!identity)clearSource();else if(policy.isEmpty()){ids=excluded;rev=policyRevision;}
        bool policyChanged=rev!=policyRevision||ids!=excluded;providerOrigin=origin;username=raw["username"].toString();password=raw["password"].toString();version=incomingVersion;currentScope=incomingAccount+':'+version;deadline=expiry;excluded=ids;policyRevision=rev;if(policyChanged){catalogs.remove("live");catalogIndices.remove("live");catalogSaved.remove("live");favoriteItems.erase(std::remove_if(favoriteItems.begin(),favoriteItems.end(),[this](const QVariant&v){auto i=v.toMap();return i["kind"]=="live"&&excluded.contains(i["id"].toString());}),favoriteItems.end());}emit q->accessExtended(deadline,currentScope);return true;
    }
    bool installWelcome(const QJsonObject &raw){auto state=raw["state"].toString();if(raw["campaign"].toString()!="welcome-monthly-50-v1"||!raw["eligible"].isBool()||!QStringList{"pending","dismissed","not_eligible","redeemed"}.contains(state))return false;bool eligible=raw["eligible"].toBool();if(eligible!=(state=="pending"||state=="dismissed")||!raw["offers"].isArray()||raw["offers"].toArray().size()!=(eligible?2:0))return false;QSet<int> users;for(const auto&v:raw["offers"].toArray()){auto o=v.toObject();int u=o["users"].toInt();if(!o["users"].isDouble()||!QList<int>{1,2}.contains(u)||users.contains(u)||o["id"].toString()!="welcome-monthly-50-v1"||o["currency"].toString()!="try"||o["durationMonths"].toInt()!=1||o["amountMinor"].toInt()!=(u==1?12500:19950)||o["regularAmountMinor"].toInt()!=(u==1?25000:39900)||o["packageSlug"].toString()!=(u==1?"1-ay":"1-ay-2-kullanici"))return false;users.insert(u);}auto counts=raw["catalogue"].toObject();if(eligible&&counts.isEmpty())return false;QVariantMap next{{"state",state},{"eligible",eligible},{"showPrompt",eligible&&state=="pending"},{"singlePriceMinor",12500},{"dualPriceMinor",19950}};for(auto field:QStringList{"movies","live","series"}){auto v=counts[field];if(eligible&&(!v.isDouble()||v.toDouble()!=std::floor(v.toDouble())||v.toDouble()<0||v.toDouble()>1000000))return false;next[field]=v.toInt();}offer=next;return true;}
    void refreshAccount(bool withWelcome,Done complete={}){
        if(!session.valid()){boot=false;working=false;changed();if(complete)complete(false);return;}refreshing=true;const auto auth=authGeneration;const auto ticket=++accountFlight;
        api("/me","GET",{},[this,withWelcome,complete,auth,ticket](int status,QJsonDocument doc){
            if(ticket!=accountFlight||auth!=authGeneration)return;
            const auto user=doc.object()["user"].toObject();
            const auto accountId=user["id"].toString();
            if (status == 200 && !accountId.isEmpty() && accountId != session.accountID) {
                q->logout();
                fail(QString::fromUtf8("Bağlanan hesap doğrulanamadı. E-posta ile yeniden giriş yap."));
                return;
            }
            if(status!=200||accountId.isEmpty()||!user["hasAssignedLink"].isBool()||!user["hasActiveSubscription"].isBool()){refreshing=false;boot=false;working=false;if(status==200)revoke();fail();if(complete)complete(false);return;}
            if (pairState == "authorized") {
                analyticsSession();
                screen(currentRoute);
            }
            installTrialCountdown(doc.object()["trialCountdown"]);auto package=user["activePackage"].toObject();auto title=Catalog::clean(package["title"],256);auto end=date(package["endsAt"]);bool blocked=user["status"].toString()=="blocked",eligible=!blocked&&user["hasAssignedLink"].toBool()&&user["hasActiveSubscription"].toBool()&&end>now();
            currentAccount={{"packageTitle",title},{"canPlay",false},{"trial",title==QString::fromUtf8("3 Saat Deneme")||title==QString::fromUtf8("24 Saat Test")},{"expiresAt",end},{"message",eligible?QString::fromUtf8("İzleme erişimin açık."):blocked?QString::fromUtf8("Hesabın için destek ekibimizle iletişime geç."):!user["hasAssignedLink"].toBool()?QString::fromUtf8("İçerik bağlantın henüz hazır değil."):QString::fromUtf8("Aktif izleme erişimin bulunmuyor.")}};
            for(const auto &key:QStringList{"firstName","lastName","email","phone"}) {
                const auto field=Catalog::clean(user.value(key),254);
                if(!field.isEmpty())currentAccount[key]=field;
            }
            auto finish=[this,withWelcome,complete,auth,ticket](bool access){if(auth!=authGeneration||ticket!=accountFlight)return;currentAccount["canPlay"]=access;if(access)currentAccount["expiresAt"]=deadline;auto done=[this,complete,ticket]{if(ticket!=accountFlight)return;refreshing=false;working=false;boot=false;failure.clear();changed();if(!currentScope.isEmpty()){loadLibrary(false);loadRoute(false);}if(complete)complete(true);};if(withWelcome)api("/me/welcome-offer","GET",{},[this,done,ticket,complete](int status,QJsonDocument doc){if(ticket!=accountFlight)return;if(status!=200||!installWelcome(doc.object())){if(pairAdopted){refreshing=false;working=false;boot=false;fail(QString::fromUtf8("Hesap bilgileri yüklenemedi. Yeniden dene."));if(complete)complete(false);return;}if(status==200)fail(QString::fromUtf8("Karşılama bilgileri doğrulanamadı."));}done();});else done();};
            if(!eligible){revoke();finish(false);return;}
            api("/me/provider-session","GET",{},[this,finish,ticket,complete](int status,QJsonDocument doc){
                if(ticket!=accountFlight)return;
                const bool valid=status==200&&installProvider(doc.object());
                if(!valid){
                    revoke();
                    currentAccount["canPlay"]=false;
                    currentAccount["message"]=status==403
                        ? QString::fromUtf8("Bu hesap için izleme izni doğrulanamadı. Hesabını ve paketini kontrol et.")
                        : QString::fromUtf8("İçerik bağlantısı kurulamadı. Yeniden dene.");
                    if(pairState=="authorized"&&status!=403){
                        refreshing=false;working=false;boot=false;
                        fail(currentAccount["message"].toString());
                        if(complete)complete(false);
                        return;
                    }
                }
                finish(valid);
            });
        });
    }
    void providerRequest(QString action, QString id, Reply callback, std::shared_ptr<qsizetype> byteBudget={}) {
        const auto scope = currentScope;
        const auto generation = sourceGeneration;
        if (!sourceValid(scope,generation)) { callback(403,{}); return; }
        static const QSet<QString> actions{"get_vod_categories","get_vod_streams","get_series_categories",
            "get_series","get_live_categories","get_live_streams","get_series_info","get_short_epg"};
        if (!actions.contains(action) || (boundProvider() && action=="get_vod_streams" && id.isEmpty())) {
            callback(0,{}); return;
        }
        QUrl url(providerOrigin+"/player_api.php");
        QByteArray query="username="+QUrl::toPercentEncoding(username)+"&password="+QUrl::toPercentEncoding(password)
                         +"&action="+QUrl::toPercentEncoding(action);
        if (!id.isEmpty()) {
            if (Catalog::id(id).isEmpty()) { callback(0,{}); return; }
            query += action=="get_series_info" ? "&series_id=" : action=="get_vod_streams" ? "&category_id=" : "&stream_id=";
            query += QUrl::toPercentEncoding(id);
        }
        if (action=="get_short_epg") query+="&limit=24";
        url.setQuery(QString::fromLatin1(query),QUrl::StrictMode);
        request(url,"GET",{},{},[this,scope,generation,callback](int status,QJsonDocument doc){
            if(!sourceValid(scope,generation))return;
            if(status==401||status==403){revoke();callback(403,{});return;}
            callback(status,doc);
        },scope,true,byteBudget);
    }

    struct MovieBatch {
        QStringList ids;
        QList<QJsonArray> pages;
        qsizetype next=0, remaining=0, rows=0;
        std::shared_ptr<qsizetype> bytesLeft = std::make_shared<qsizetype>(32*1024*1024);
        Reply done;
    };

    void nextMoviePage(const std::shared_ptr<MovieBatch> &batch) {
        if (!batch->done || batch->next >= batch->ids.size()) return;
        const auto index = batch->next++;
        const auto id = batch->ids.at(index);
        providerRequest("get_vod_streams",id,[this,index,id,batch](int status,QJsonDocument doc){
            if (!batch->done) return;
            if (status!=200 || !doc.isArray() || doc.array().size()>50000-batch->rows) {
                std::exchange(batch->done,Reply{})(0,{});
                return;
            }
            // Some providers ignore category_id. Keep only rows in the requested group.
            auto &page = batch->pages[index];
            const auto rows = doc.array();
            for (const auto &row : rows)
                if (Catalog::id(row.toObject()["category_id"]) == id) page.append(row);
            batch->rows += page.size();
            if (--batch->remaining) { nextMoviePage(batch); return; }
            // Group order, not request completion order, determines duplicate precedence.
            QJsonArray result;
            for (const auto &group : std::as_const(batch->pages))
                for (const auto &row : group) result.append(row);
            std::exchange(batch->done,Reply{})(200,QJsonDocument(result));
        },batch->bytesLeft);
    }

    void nativeMovies(const QJsonArray &groups, Reply done) {
        auto batch = std::make_shared<MovieBatch>();
        try { batch->ids = Catalog::nativeMovieGroups(groups); }
        catch (...) { done(0,{}); return; }
        if (batch->ids.isEmpty()) { done(200,QJsonDocument(QJsonArray{})); return; }
        batch->remaining = batch->ids.size();
        batch->pages.resize(batch->remaining);
        batch->done = std::move(done);
        for (int i=0; i<3; ++i) nextMoviePage(batch);
    }

    QVariantList all()const{QVariantList rows;for(const auto&kind:QStringList{"movie","series","live"})rows+=catalogs.value(kind);return rows;}
    QVariantList routeRows() const {
        if (currentRoute=="home" || currentRoute=="search") return all();
        if (currentRoute=="favorites") return favoriteItems;
        if (currentRoute=="movies") return catalogs.value("movie");
        if (currentRoute=="series") return catalogs.value("series");
        if (currentRoute=="live") return catalogs.value("live");
        return {};
    }
    void resetBrowse() {
        ++viewGeneration;
        ++browseRevision;
        queryTimer.stop();
        q->cancelQuickSearch();
        currentHero.clear();
        currentHeroes.clear();
        currentShelves.clear();
        visibleItems.clear();
        filtered.clear();
        currentCategories.clear();
        currentCountries.clear();
        rowCount=0;
        programmeStatus="idle";
    }
    void rebuild() {
        const auto rows=routeRows();
        const auto ticket=++viewGeneration;
        const auto route=currentRoute, query=searchQuery, category=selectedCategory, country=selectedCountry;
        const auto timestamp=now();
        auto *watcher=new QFutureWatcher<QVariantMap>(q);
        QObject::connect(watcher,&QFutureWatcher<QVariantMap>::finished,q,[this,watcher,ticket,query]{
            const auto result=watcher->result();
            watcher->deleteLater();
            if(ticket!=viewGeneration || query!=searchQuery) return;
            filtered=result.value("filtered").toList();
            visibleItems=filtered.mid(0,visible);
            rowCount=result.value("rowCount").toInt();
            currentCategories=result.value("categories").toList();
            currentCountries=result.value("countries").toList();
            currentShelves=result.value("shelves").toList();
            currentHeroes=result.value("heroes").toList();
            currentHero=result.value("hero").toMap();
            selectedCategory=result.value("category").toString();
            ++browseRevision;
            if(searchMeasurementPending&&!queryTimer.isActive()) {
                searchMeasurementPending=false;
                q->recordAnalytics("search",{{"query_length",query.size()},{"result_count",filtered.size()}},searchAnalyticsEpoch);
            }
            changed();
        });
        watcher->setFuture(QtConcurrent::run([rows,route,query,category,country,timestamp,store=cache] {
            const bool live=route=="live";
            const auto groups=Catalog::categories(rows,live,country);
            auto selected=category;
            if(live && std::none_of(groups.cbegin(),groups.cend(),[&](const QVariant &v) {
                return v.toMap().value("id")==selected;
            })) selected=groups.value(0).toMap().value("id").toString();
            QVariantMap result;
            if(!live && route!="account" && query.trimmed().isEmpty() && selected.isEmpty() && !rows.isEmpty()) {
                result=Catalog::presentation(route,rows,timestamp);
                if(route=="home") {
                    const auto recent=store.continueWatching(rows);
                    if(!recent.isEmpty()) {
                        auto list=result.value("shelves").toList();
                        list.prepend(QVariantMap{{"id","continue-watching"},{"title",QString::fromUtf8("İzlemeye devam et")},{"items",recent}});
                        result["shelves"]=list;
                    }
                }
            }
            result["category"]=selected;
            result["rowCount"]=int(rows.size());
            result["filtered"]=Catalog::filter(rows,query,selected,country);
            result["categories"]=groups;
            if(live) result["countries"]=Catalog::countries(rows);
            return result;
        }));
        changed();
    }
    QVariantList referenceValues() const {QVariantList result;for(const auto &ref:references)result.append(ref);return result;}
    void installCatalog(const QString &kind,QVariantList rows){
        q->recordAnalytics("catalog_page_loaded",{{"content_type",kind},{"result_count",rows.size()}},catalogAnalyticsEpoch.value(kind,analyticsEpoch));
        QHash<QString,int> index;index.reserve(rows.size());
        for(qsizetype i=0;i<rows.size();++i){const auto item=rows.at(i).toMap();index.insert(item.value("id").toString(),int(i));}
        catalogs.insert(kind,std::move(rows));catalogIndices.insert(kind,std::move(index));
    }
    QVariantMap indexedItem(const QString &kind,const QString &id) const {
        const auto offset=catalogIndices.value(kind).value(id,-1);const auto rows=catalogs.value(kind);
        return offset>=0&&offset<rows.size()?rows.at(offset).toMap():QVariantMap{};
    }
    void resolveFavorites(){
        QVariantList resolved;QSet<QString> seen;
        for(const auto &reference:references){
            const auto kind=reference.value("kind").toString();auto id=reference.value("id").toString();if(kind=="live")id=liveAliases.value(id,id);
            const auto item=indexedItem(kind,id);const auto key=Catalog::key(item);
            if(!item.isEmpty()&&!seen.contains(key)){resolved.append(item);seen.insert(key);}
        }
        if(libraryScope==currentScope){favoriteItems=resolved;cache.write(currentScope,"library",QVariantMap{{"favorites",favoriteItems},{"references",referenceValues()},{"watched",QStringList(watched.values())}},deadline,now());}rebuild();
    }
    void ensureCatalog(QString kind,bool force,Done done={}){
        const bool boundNative = boundProvider();
        const QString cacheName = (boundNative ? "native-general-v1-" : "catalog-v2-") + kind;
        if(!catalogFlights.contains(kind))catalogAnalyticsEpoch[kind]=analyticsEpoch;
        auto scope=currentScope;auto generation=sourceGeneration;if(!sourceValid(scope,generation)){if(done)done(false);return;}
        if(!force){if(catalogs.contains(kind)){if(done)done(true);if(now()-catalogSaved.value(kind)<6LL*3600000)return;ensureCatalog(kind,true);return;}if(!diskChecked.contains(kind)){
                diskChecked.insert(kind);catalogFlights[kind]={};if(done)catalogFlights[kind].append(done);working=true;changed();
                auto store=cache;auto expiry=deadline;auto timestamp=now();auto exclusions=excluded;auto *watcher=new QFutureWatcher<QVariantMap>(q);
                QObject::connect(watcher,&QFutureWatcher<QVariantMap>::finished,q,[this,watcher,scope,generation,kind]{auto result=watcher->result();watcher->deleteLater();if(!sourceValid(scope,generation))return;auto callbacks=catalogFlights.take(kind);working=!catalogFlights.isEmpty();if(result["hit"].toBool()){installCatalog(kind,result["rows"].toList());catalogSaved[kind]=result["saved"].toLongLong();if(kind=="live"){liveAliases.clear();auto map=result["aliases"].toMap();for(auto i=map.begin();i!=map.end();++i)liveAliases[i.key()]=i.value().toString();}resolveFavorites();for(const auto&cb:callbacks)cb(true);if(now()-catalogSaved.value(kind)>=6LL*3600000)ensureCatalog(kind,true);}else {if(callbacks.isEmpty())ensureCatalog(kind,true);else for(const auto&cb:callbacks)ensureCatalog(kind,true,cb);}});
                watcher->setFuture(QtConcurrent::run([store,scope,kind,expiry,timestamp,exclusions,cacheName]{qint64 saved=0;auto hit=store.read(scope,cacheName,expiry,timestamp,&saved);if(!hit.isValid())return QVariantMap{{"hit",false}};auto raw=hit.toList();if(raw.size()>50000)return QVariantMap{{"hit",false}};for(auto &v:raw){auto item=v.toMap();if(!Catalog::validItem(item,scope)||item["kind"]!=kind)return QVariantMap{{"hit",false}};Catalog::indexSearch(item);v=item;}QHash<QString,QString> aliases;auto rows=kind=="live"?Catalog::curateLive(raw,exclusions,&aliases):raw;QVariantMap mapping;for(auto i=aliases.begin();i!=aliases.end();++i)mapping[i.key()]=i.value();return QVariantMap{{"hit",true},{"saved",saved},{"rows",rows},{"aliases",mapping}};}));
                return;
            }}
        if(catalogFlights.contains(kind)){if(done)catalogFlights[kind].append(done);return;}catalogFlights[kind]={};if(done)catalogFlights[kind].append(done);working=true;changed();
        struct Pair{QJsonArray rows,groups;int pending=2;bool valid=true;};auto pair=std::make_shared<Pair>();auto receive=[this,pair,scope,generation,kind,cacheName,boundNative](bool groups,int status,QJsonDocument doc){if(!sourceValid(scope,generation))return;if(status!=200||!doc.isArray())pair->valid=false;else if(groups)pair->groups=doc.array();else pair->rows=doc.array();if(--pair->pending)return;
            if(!pair->valid){auto callbacks=catalogFlights.take(kind);working=!catalogFlights.isEmpty();fail(QString::fromUtf8("İçerikler yüklenemedi. Yeniden dene."));for(const auto&cb:callbacks)cb(false);return;}
            auto *watcher=new QFutureWatcher<QVariantMap>(q);auto exclusions=excluded;const auto expiry=deadline,saved=now();
            QObject::connect(watcher,&QFutureWatcher<QVariantMap>::finished,q,[this,watcher,kind,scope,generation,cacheName]{auto result=watcher->result();watcher->deleteLater();if(!sourceValid(scope,generation))return;bool success=result.value("ok").toBool();if(success){cache.writeEncoded(scope,cacheName,result["cache"].toByteArray());installCatalog(kind,result["rows"].toList());if(kind=="live"){liveAliases.clear();auto map=result["aliases"].toMap();for(auto i=map.begin();i!=map.end();++i)liveAliases[i.key()]=i.value().toString();}catalogSaved[kind]=now();resolveFavorites();}auto callbacks=catalogFlights.take(kind);working=!catalogFlights.isEmpty();if(!success)fail(QString::fromUtf8("İçerikler yüklenemedi. Yeniden dene."));else failure.clear();rebuild();for(const auto&callback:callbacks)callback(success);});
            watcher->setFuture(QtConcurrent::run([kind,pair,scope,exclusions,expiry,saved,boundNative]{try{auto raw=Catalog::parse(kind,pair->rows,pair->groups,scope,boundNative);QHash<QString,QString> aliases;auto rows=kind=="live"?Catalog::curateLive(raw,exclusions,&aliases):raw;QVariantMap map;for(auto i=aliases.begin();i!=aliases.end();++i)map[i.key()]=i.value();return QVariantMap{{"ok",true},{"cache",MetadataStore::encode(scope,raw,expiry,saved)},{"rows",rows},{"aliases",map}};}catch(...){return QVariantMap{{"ok",false}};}}));
        };
        if (kind=="movie" && boundNative) {
            providerRequest("get_vod_categories",{},[this,receive](int status,QJsonDocument doc){
                receive(true,status,doc);
                if (status!=200 || !doc.isArray()) { receive(false,0,{}); return; }
                nativeMovies(doc.array(),[receive](int s,QJsonDocument rows){ receive(false,s,rows); });
            });
            return;
        }
        providerRequest(kind=="movie"?"get_vod_categories":kind=="series"?"get_series_categories":"get_live_categories",{},[receive](int s,QJsonDocument d){receive(true,s,d);});providerRequest(kind=="movie"?"get_vod_streams":kind=="series"?"get_series":"get_live_streams",{},[receive](int s,QJsonDocument d){receive(false,s,d);});
    }
    void loadRoute(bool force){if(currentScope.isEmpty()){rebuild();return;}if(currentRoute=="movies")ensureCatalog("movie",force);else if(currentRoute=="series")ensureCatalog("series",force);else if(currentRoute=="live")ensureCatalog("live",force);else if(currentRoute=="home"||currentRoute=="search"){for(const auto&kind:QStringList{"movie","series","live"})ensureCatalog(kind,force);}else if(currentRoute=="favorites")loadLibrary(force);rebuild();}
    QVariantMap reference(const QVariantMap &item)const{QVariantMap ref{{"source","personal"},{"sourceVersion",version},{"kind",item.value("kind")},{"id",item.value("id")}};if(!item.value("extension").toString().isEmpty())ref["extension"]=item.value("extension");if(item.value("kind")=="episode")ref["seriesId"]=item.value("seriesID");return ref;}
    void loadLibrary(bool force){auto scope=currentScope;auto generation=sourceGeneration;if(!sourceValid(scope,generation))return;if(libraryScope!=scope){auto hit=cache.read(scope,"library",deadline,now()).toMap();auto favorites=hit["favorites"].toList();bool valid=favorites.size()<=500;for(const auto&v:favorites)if(!Catalog::validItem(v.toMap(),scope)||v.toMap()["kind"]=="episode"||(v.toMap()["kind"]=="live"&&excluded.contains(v.toMap()["id"].toString())))valid=false;if(valid){favoriteItems=favorites;for(const auto&v:hit["references"].toList()){auto r=v.toMap();if(r["sourceVersion"]==version&&QStringList{"live","movie","series"}.contains(r["kind"].toString())&&!Catalog::id(QJsonValue::fromVariant(r["id"])).isEmpty())references[r["kind"].toString()+"::"+r["id"].toString()]=r;}for(const auto&v:hit["watched"].toStringList())watched.insert(v);libraryScope=scope;changed();}}
        if(!force&&libraryScope==scope&&references.isEmpty()&&!favoriteItems.isEmpty())return;int before=revision;api("/me/personal-library","GET",{},[this,scope,generation,before](int status,QJsonDocument doc){if(!sourceValid(scope,generation)||status!=200)return;auto raw=doc.object();if(!raw["favorites"].isArray()||!raw["watched"].isArray()||raw["favorites"].toArray().size()>500||raw["watched"].toArray().size()>20000)return;if(before!=revision)return;QHash<QString,QVariantMap> refs;QSet<QString> watchedKeys;auto consume=[this](const QJsonArray &rows,bool episodes,QHash<QString,QVariantMap> &refs,QSet<QString> &watched){for(const auto&v:rows){const auto r=v.toObject();auto kind=r["kind"].toString(),id=Catalog::id(r["id"]),series=Catalog::id(r["seriesId"]);if(r["source"].toString()!="personal"||r["sourceVersion"].toString()!=version||id.isEmpty()||episodes!=(kind=="episode")||!QStringList{"live","movie","series","episode"}.contains(kind)||(episodes?series.isEmpty():r.contains("seriesId")))continue;auto k=kind+':'+series+':'+id;if(episodes)watched.insert(k);else refs[k]=r.toVariantMap();}};consume(raw["favorites"].toArray(),false,refs,watchedKeys);consume(raw["watched"].toArray(),true,refs,watchedKeys);references=refs;watched=watchedKeys|watchedWrites;libraryScope=scope;revision++;QSet<QString> kinds;for(auto r:references)kinds.insert(r["kind"].toString());for(const auto&kind:kinds)ensureCatalog(kind,false);resolveFavorites();});
    }
    QVariantMap knownItem(const QVariantMap &requested) const {
        const auto kind=requested.value("kind").toString();
        if(kind!="episode")return indexedItem(kind,requested.value("id").toString());
        const auto rows=Catalog::episodes(details.value(requested.value("seriesID").toString()));
        for(const auto &value:rows){const auto item=value.toMap();if(Catalog::key(item)==Catalog::key(requested)&&item.value("scope")==currentScope)return item;}return {};
    }
    void canonical(QVariantMap requested,std::function<void(QVariantMap)> done){auto scope=currentScope;auto gen=sourceGeneration;if(!Catalog::validItem(requested,scope)||!sourceValid(scope,gen)){done({});return;}auto kind=requested["kind"].toString();if(kind=="episode"){QVariantMap parent{{"kind","series"},{"id",requested["seriesID"]},{"scope",scope}};getDetail(parent,[this,requested,done](QVariantMap detail){for(const auto&v:Catalog::episodes(detail)){auto i=v.toMap();if(i["id"]==requested["id"]){done(i);return;}}done({});});return;}ensureCatalog(kind,false,[this,requested,done,scope,gen,kind](bool ok){if(!ok||!sourceValid(scope,gen)){done({});return;}auto id=requested.value("id").toString();if(kind=="live")id=liveAliases.value(id,id);done(indexedItem(kind,id));});}
    void getDetail(QVariantMap parent,std::function<void(QVariantMap)> done,std::function<bool()> eligible={},bool force=false,bool quiet=false){
        const auto scope=currentScope;const auto generation=sourceGeneration,epoch=detailEpoch;
        canonical(parent,[this,done,scope,generation,epoch,eligible,force,quiet](QVariantMap verified){
            if((eligible&&!eligible())||epoch!=detailEpoch||!sourceValid(scope,generation))return;
            if(verified.isEmpty()||verified.value("kind")!="series"){done({});return;}
            const auto id=verified.value("id").toString();
            auto valid=[&](const QVariantMap &cached){
                const auto series=cached.value("series").toMap();if(series.value("id").toString()!=id||!Catalog::validItem(series,scope))return false;
                const auto rows=Catalog::episodes(cached);if(rows.size()>5000)return false;
                for(const auto &value:rows){const auto item=value.toMap();if(!Catalog::validItem(item,scope)||item.value("seriesID").toString()!=id)return false;}return true;
            };
            if(!force){
                QVariantMap cached; qint64 saved=0;
                if(details.contains(id)){saved=detailSaved.value(id);if(saved<=now()&&now()-saved<7LL*86400000)cached=details.value(id);}
                if(cached.isEmpty()&&!bypassDetailDisk){auto hit=cache.read(scope,"series-"+id,deadline,now(),&saved).toMap();if(valid(hit))cached=hit;}
                if(!cached.isEmpty()){
                    details[id]=cached;detailSaved[id]=saved;done(cached);
                    if(now()-saved>=6LL*3600000&&!detailRefreshing.contains(id)){
                        auto update=[this,id,scope,generation,epoch](QVariantMap updated){
                            if(updated.isEmpty()||epoch!=detailEpoch||!sourceValid(scope,generation))return;
                            const auto selected=detail.value("series").toMap();
                            if(selected.value("id").toString()==id&&selected.value("scope").toString()==scope){detail=updated;changed();}
                        };
                        getDetail(verified,update,{},true,true);
                    }
                    return;
                }
            }
            detailRefreshing.insert(id);
            providerRequest("get_series_info",id,[this,verified,id,scope,generation,epoch,done,eligible,quiet](int status,QJsonDocument doc){
                if(epoch!=detailEpoch||!sourceValid(scope,generation))return;
                detailRefreshing.remove(id);if(eligible&&!eligible())return;
                try{
                    if(status!=200||!doc.isObject())throw std::runtime_error("detail");
                    auto result=Catalog::series(doc.object(),verified);
                    if(details.size()>=24&&!details.contains(id)){auto oldest=detailSaved.begin();for(auto i=detailSaved.begin();i!=detailSaved.end();++i)if(i.value()<oldest.value())oldest=i;details.remove(oldest.key());detailSaved.erase(oldest);}
                    details[id]=result;detailSaved[id]=now();cache.write(scope,"series-"+id,result,deadline,now());done(result);
                }catch(...){if(!quiet){fail(QString::fromUtf8("Bölümler yüklenemedi."));done({});}}
            });
        });
    }
    void failPlaybackMeasurement(quint64 serial,quint64 epoch,QString reason){if(!serial||analyticsPendingAttempt!=serial)return;analyticsPendingAttempt=0;emit q->analyticsPlaybackFailed(serial,epoch,std::move(reason));}
    void playback(QVariantMap request,bool exact){
        failPlaybackMeasurement(analyticsPendingAttempt,analyticsPendingEpoch,"canceled");
        int serial=++playbackSerial;auto before=currentScope;const auto analyticsTicket=analyticsEpoch;const auto startedAt=options.analyticsClock();
        if(!Catalog::validItem(request,before))return;
        const bool measured=!exact&&session.valid()&&analytics->available()&&analytics->choice()=="accepted";
        if(measured){analyticsPendingAttempt=serial;analyticsPendingEpoch=analyticsTicket;emit q->analyticsPlaybackRequested(request,serial,analyticsTicket,startedAt);}
        if(deadline&&deadline<=now()){failPlaybackMeasurement(serial,analyticsTicket,"access_denied");revoke();return;}
        refreshAccount(false,[this,request,before,serial,exact,analyticsTicket,startedAt,measured](bool ok){
            if(serial!=playbackSerial)return;
            if(!ok||currentScope!=before||!currentAccount["canPlay"].toBool()){failPlaybackMeasurement(serial,analyticsTicket,!ok?"network":currentScope!=before?"source_unavailable":"access_denied");return;}
            auto emitMedia=[this,serial,before,exact,analyticsTicket,startedAt,measured](QVariantMap item){
                if(serial!=playbackSerial)return;
                if(item.isEmpty()||!sourceValid(before,sourceGeneration)){failPlaybackMeasurement(serial,analyticsTicket,"source_unavailable");return;}
                auto kind=item["kind"].toString();if(kind=="series"||!QSet<QString>{"ts","m3u8","mp4","mkv","avi"}.contains(item["extension"].toString())||(kind=="live"&&excluded.contains(item["id"].toString()))){failPlaybackMeasurement(serial,analyticsTicket,"unsupported");return;}
                auto user=QString::fromLatin1(QUrl::toPercentEncoding(username)),pass=QString::fromLatin1(QUrl::toPercentEncoding(password));
                QUrl url(providerOrigin+'/'+(kind=="episode"?"series":kind)+'/'+user+'/'+pass+'/'+item["id"].toString()+'.'+item["extension"].toString(),QUrl::StrictMode);if(!url.isValid() || (providerOrigin==ProviderAccess::boundOrigin && !ProviderAccess::boundStream(url))){failPlaybackMeasurement(serial,analyticsTicket,"source_unavailable");return;}
                QVariantMap media{{"item",item},{"url",url.toString(QUrl::FullyEncoded)},{"expiresAt",deadline},{"scope",currentScope},{"resumeMs",cache.position(item)},{"next",q->nextEpisode(item)},{"analyticsContinuation",exact},{"analyticsAttempt",measured?qulonglong(serial):qulonglong(0)},{"analyticsEpoch",qulonglong(analyticsTicket)},{"analyticsStartedAt",startedAt}};
                if(!exact&&measured){QVariantMap values{{"content_type",kind},{"content_id",DesktopAnalytics::contentReference(item)}};const auto label=DesktopAnalytics::catalogLabel(item["title"].toString());if(!label.isEmpty())values["content_name"]=label;q->recordAnalytics("select_content",values,analyticsTicket);}
                if(analyticsPendingAttempt==quint64(serial))analyticsPendingAttempt=0;
                failure.clear();changed();emit q->playbackReady(media);
            };
            if(request["kind"]=="series"&&!exact){getDetail(request,[this,emitMedia](QVariantMap d){auto rows=Catalog::episodes(d);auto selected=cache.latestEpisode(rows);if(selected.isEmpty())for(const auto&v:rows){auto i=v.toMap();if(!watched.contains(Catalog::key(i))){selected=i;break;}}if(selected.isEmpty()&&!rows.isEmpty())selected=rows.first().toMap();emitMedia(selected);});}
            else canonical(request,emitMedia);
        });
    }
};

DesktopRepository::DesktopRepository(QObject *parent):DesktopRepository(RepositoryOptions{},parent){}
DesktopRepository::DesktopRepository(const RepositoryOptions &options,QObject *parent):QObject(parent),d(std::make_unique<Private>(this,options)){}
DesktopRepository::~DesktopRepository(){d->cancelEmail();d->cancelPairing(true);d->authGeneration++;d->abort();}
#define GET(type,name,value) type DesktopRepository::name() const{return value;}
GET(bool,bootstrapping,d->boot) GET(bool,authenticated,d->session.valid()) GET(bool,busy,d->working||d->refreshing||d->detailLoading) GET(bool,loadingMore,d->moreLoading) GET(bool,hasMore,d->filtered.size()>d->visibleItems.size()) GET(bool,welcomeVisible,d->offer.value("showPrompt").toBool()) GET(bool,posterSoundEnabled,d->sound)
GET(bool,analyticsAvailable,d->analytics->available()) GET(bool,analyticsPromptVisible,d->analytics->promptVisible()) GET(QString,analyticsChoice,d->analytics->choice())
GET(QString,error,d->failure) GET(QString,route,d->currentRoute) GET(QString,query,d->searchQuery) GET(QString,category,d->selectedCategory) GET(QString,country,d->selectedCountry) GET(QString,codeSuffix,d->session.codeSuffix) GET(QString,scope,d->currentScope)
GET(QVariantMap,account,d->currentAccount) GET(QVariantMap,hero,d->currentHero) GET(QVariantMap,seriesDetail,d->detail) GET(QVariantMap,welcome,d->offer) GET(QVariantList,shelves,d->currentShelves) GET(QVariantList,items,d->visibleItems) GET(QVariantList,categories,d->currentCategories) GET(QVariantList,countries,d->currentCountries) GET(QVariantList,favorites,d->favoriteItems) GET(QVariantList,programmes,d->epgRows) GET(int,libraryRevision,d->revision) GET(qint64,expiresAt,d->deadline)
GET(int,rowCount,d->rowCount) GET(int,matchCount,int(d->filtered.size())) GET(int,browseRevision,d->browseRevision)
GET(QVariantList,heroes,d->currentHeroes) GET(QString,programmeStatus,d->programmeStatus)
#undef GET
QString DesktopRepository::sectionTitle()const {static const QHash<QString,QString> titles{{"home",QString::fromUtf8("Ana Sayfa")},{"movies",QString::fromUtf8("Filmler")},{"series",QString::fromUtf8("Diziler")},{"live",QString::fromUtf8("Canlı TV")},{"favorites",QString::fromUtf8("Favoriler")},{"account",QString::fromUtf8("Hesabım")},{"search",QString::fromUtf8("Ara")}};return titles.value(d->currentRoute);}
void DesktopRepository::restore(){d->session=d->vault.load();d->analyticsSession();d->boot=true;d->changed();if(!d->session.valid()){d->screen("login");d->boot=false;d->changed();return;}d->screen(d->currentRoute);d->refreshAccount(true);}
QString DesktopRepository::pairingCode()const{return d->pairCode;}
QString DesktopRepository::pairingQrSource()const{return d->pairQr;}
QString DesktopRepository::pairingStatus()const{return d->pairState;}
int DesktopRepository::pairingRemaining()const{return d->pairRemaining;}
bool DesktopRepository::emailLoginPending() const { return !d->emailReply.isNull(); }
bool DesktopRepository::emailCodePending() const { return !d->emailChallenge.isEmpty(); }
QString DesktopRepository::maskedEmail() const { return d->emailMask; }
int DesktopRepository::emailResendSeconds() const { return d->resendRemaining; }
qint64 DesktopRepository::trialRemainingSeconds()const{return d->trialClock.remainingSeconds(d->trialNow());}
QString DesktopRepository::trialCountdownStatus()const{
    using Status=TrialCountdownClock::Status;
    switch(d->trialClock.status(d->trialNow())){
    case Status::Pending:return QStringLiteral("pending");case Status::Active:return QStringLiteral("active");
    case Status::Expired:return QStringLiteral("expired");case Status::Unavailable:return QStringLiteral("unavailable");
    default:return QStringLiteral("none");
    }
}
QString DesktopRepository::trialCountdownText()const{
    using Status=TrialCountdownClock::Status;
    switch(d->trialClock.status(d->trialNow())){
    case Status::Active:{const auto seconds=trialRemainingSeconds();return QString::fromUtf8("Deneme · ")+QStringLiteral("%1:%2:%3").arg(seconds/3600,2,10,QChar('0')).arg((seconds/60)%60,2,10,QChar('0')).arg(seconds%60,2,10,QChar('0'));}
    case Status::Pending:return QString::fromUtf8("Deneme hazırlanıyor");
    case Status::Expired:return QString::fromUtf8("Denemen sona erdi");
    case Status::Unavailable:return QString::fromUtf8("Deneme süresi doğrulanıyor");
    default:return {};
    }
}
void DesktopRepository::startDeviceLogin(){d->beginPairing();}
void DesktopRepository::loginWithPassword(QString email,QString password){d->beginEmail(email,&password);}
void DesktopRepository::requestEmailCode(QString email){d->beginEmail(email,nullptr);}
void DesktopRepository::verifyEmailCode(QString code){d->verifyEmail(code.trimmed());}
void DesktopRepository::cancelEmailLogin(){
    if (d->session.valid()) return;
    d->cancelEmail();
    if (d->pairState.isEmpty()) d->failure.clear();
    d->changed();
}
void DesktopRepository::cancelDeviceLogin(){d->cancelPairing();d->changed();}
void DesktopRepository::retryDeviceBootstrap(){if(d->session.valid()&&!d->refreshing){d->failure.clear();d->pairState="authorized";const auto epoch=d->pairEpoch;d->refreshAccount(true,[this,epoch](bool ok){if(epoch==d->pairEpoch&&d->pairAdopted){d->pairState=ok?"complete":"bootstrap_error";d->changed();}});d->changed();}}
void DesktopRepository::logout(){d->cancelEmail();d->cancelPairing(true);d->failPlaybackMeasurement(d->analyticsPendingAttempt,d->analyticsPendingEpoch,"canceled");d->analyticsPlayerVisible=false;if(d->session.valid())d->analytics->recordLogoutAndDetach();d->analyticsEpoch++;d->authGeneration++;d->accountFlight++;d->rotationTicket++;d->rotating=false;d->rotationWaiters.clear();d->abort();d->clearSource();d->vault.clear();d->session={};d->analyticsSession();d->analyticsScreen.clear();d->searchMeasurementPending=false;d->clearTrialCountdown();d->currentAccount.clear();d->offer.clear();d->working=false;d->refreshing=false;d->rotating=false;d->rotationWaiters.clear();d->boot=false;d->failure.clear();d->currentRoute="home";d->searchQuery.clear();d->selectedCategory.clear();d->selectedCountry.clear();emit accessRevoked();d->changed();}
void DesktopRepository::navigate(QString route){if(!QStringList{"home","movies","series","live","favorites","account","search"}.contains(route))return;d->screen(route);d->searchMeasurementPending=false;d->detailSelection++;d->epgSelection++;d->detailLoading=false;d->epgRows.clear();d->resetBrowse();d->currentRoute=route;d->visible=96;d->searchQuery.clear();d->selectedCategory.clear();d->selectedCountry.clear();d->detail.clear();d->failure.clear();d->loadRoute(false);}
void DesktopRepository::setQuery(QString query){if(query.size()>256)query=query.left(256);if(query==d->searchQuery)return;d->searchAnalyticsEpoch=d->analyticsEpoch;d->searchMeasurementPending=!query.trimmed().isEmpty();d->searchQuery=query;d->visible=96;d->queryTimer.start();d->changed();}
void DesktopRepository::setCategory(QString c){d->selectedCategory=c=="all"?QString():c;auto ref=DesktopAnalytics::categoryReference(d->selectedCategory);if(!ref.isEmpty()){QVariantMap values{{"category_id",ref}};for(const auto &row:d->currentCategories){const auto category=row.toMap();if(category["id"].toString()==d->selectedCategory){const auto label=DesktopAnalytics::catalogLabel(category["title"].toString(),80);if(!label.isEmpty())values["category_name"]=label;break;}}d->analytics->record("category_select",values);}d->visible=96;d->rebuild();}
void DesktopRepository::setCountry(QString c){if(d->currentRoute=="live")d->selectedCategory.clear();d->selectedCountry=c=="all"?QString():c;d->visible=96;d->rebuild();}
void DesktopRepository::loadMore(){if(!hasMore()||d->moreLoading)return;d->moreLoading=true;d->changed();QTimer::singleShot(0,this,[this]{d->visible+=96;d->moreLoading=false;d->visibleItems=d->filtered.mid(0,d->visible);d->changed();});}
void DesktopRepository::refresh(){d->detailSelection++;d->detailLoading=false;d->detailEpoch++;d->details.clear();d->detailSaved.clear();d->detailRefreshing.clear();d->bypassDetailDisk=true;d->failure.clear();d->refreshAccount(true,[this](bool ok){if(ok){d->bypassDetailDisk=true;d->loadRoute(true);}});}
void DesktopRepository::playItem(QVariantMap item){d->playback(std::move(item),false);}
void DesktopRepository::refreshPlayback(QVariantMap item){d->playback(std::move(item),true);}
void DesktopRepository::playAdjacentLive(QVariantMap current,int direction){
    if(current.value("kind")!="live"||direction==0||!d->sourceValid(current.value("scope").toString(),d->sourceGeneration))return;
    auto rows=d->catalogs.value("live");if(d->currentRoute=="live")rows=Catalog::filter(rows,{},d->selectedCategory,d->selectedCountry);
    if(rows.size()<2)return;auto id=d->liveAliases.value(current.value("id").toString(),current.value("id").toString());
    for(qsizetype i=0;i<rows.size();i++)if(rows[i].toMap().value("id").toString()==id){auto target=(i+(direction<0?-1:1)+rows.size())%rows.size();playItem(rows[target].toMap());return;}
}
void DesktopRepository::showSeries(QVariantMap item){
    if(item.value("kind")!="series")return;
    const auto ticket=++d->detailSelection,auth=d->authGeneration,generation=d->sourceGeneration;const auto scope=d->currentScope;
    auto current=[this,ticket,auth,generation,scope]{return ticket==d->detailSelection&&d->apiContextValid(auth,generation,scope);};
    d->detail.clear();d->detailLoading=true;d->failure.clear();d->changed();
    d->getDetail(item,[this,current](QVariantMap detail){if(!current())return;d->detailLoading=false;d->detail=detail;d->changed();},current);
}
bool DesktopRepository::isFavorite(QVariantMap item)const {if(item.value("scope").toString()!=d->currentScope)return false;auto kind=item.value("kind").toString(),id=item.value("id").toString();if(kind=="episode"){kind="series";id=item.value("seriesID").toString();}for(const auto&v:d->favoriteItems){auto i=v.toMap();if(i["kind"].toString()==kind&&i["id"].toString()==id)return true;}return false;}
void DesktopRepository::toggleFavorite(QVariantMap item){
    if(item["kind"]=="episode"){item["kind"]="series";item["id"]=item["seriesID"];item["seriesID"]=QString();}
    const bool remove=isFavorite(item);const auto analyticsTicket=d->analyticsEpoch;
    d->canonical(item,[this,remove,analyticsTicket](QVariantMap verified){
        if(verified.isEmpty())return;auto scope=d->currentScope;auto gen=d->sourceGeneration;QList<QVariantMap> refs;
        if(remove){for(const auto&ref:d->references){auto id=ref["id"].toString();if(ref["kind"]==verified["kind"]&&(verified["kind"]=="live"?d->liveAliases.value(id,id)==verified["id"].toString():id==verified["id"].toString()))refs.append(ref);}}
        else refs.append(d->reference(verified));
        QVariantMap measurement{{"content_type",verified["kind"]},{"content_id",DesktopAnalytics::contentReference(verified)}};const auto label=DesktopAnalytics::catalogLabel(verified["title"].toString());if(!label.isEmpty())measurement["content_name"]=label;
        auto index=std::make_shared<int>(0);auto sequence=std::make_shared<std::function<void()>>();
        *sequence=[this,scope,gen,remove,refs,index,sequence,measurement,analyticsTicket]{
            if(!d->sourceValid(scope,gen)){*sequence={};return;}
            if(*index>=refs.size()){if(!refs.isEmpty())recordAnalytics(remove?"remove_from_wishlist":"add_to_wishlist",measurement,analyticsTicket);d->revision++;d->resolveFavorites();*sequence={};return;}
            auto ref=refs[*index];d->api("/me/personal-library/favorites",remove?"DELETE":"PUT",{{"ref",QJsonObject::fromVariantMap(ref)}},[this,scope,gen,remove,ref,index,sequence](int status,QJsonDocument doc){
                if(!d->sourceValid(scope,gen)){*sequence={};return;}
                if(status<200||status>=300||!doc.object()["ok"].isBool()||!doc.object()["ok"].toBool()){d->fail(QString::fromUtf8("Listen güncellenemedi."));*sequence={};return;}
                auto k=ref["kind"].toString()+"::"+ref["id"].toString();if(remove)d->references.remove(k);else d->references[k]=ref;d->revision++;(*index)++;(*sequence)();
            });
        };(*sequence)();
    });
}
QVariantMap DesktopRepository::nextEpisode(QVariantMap item)const {if(item.value("scope").toString()!=d->currentScope||item.value("kind")!="episode")return {};auto rows=Catalog::episodes(d->details.value(item.value("seriesID").toString()));for(qsizetype i=0;i+1<rows.size();i++)if(Catalog::key(rows[i].toMap())==Catalog::key(item))return rows[i+1].toMap();return {};}
void DesktopRepository::saveProgress(QVariantMap item,qint64 position,qint64 duration,bool ended){Q_UNUSED(ended);if(!d->sourceValid(item.value("scope").toString(),d->sourceGeneration)||!Catalog::validItem(item,d->currentScope)||position<0||duration<=0)return;item=d->knownItem(item);if(item.isEmpty())return;d->cache.saveProgress(item,position,duration,d->now());d->progressChanged=true;if(item["kind"]!="episode"||position<duration-qMin(qint64(120000),duration/20))return;auto k=Catalog::key(item);if(d->watched.contains(k)||d->watchedWrites.contains(k))return;auto scope=d->currentScope;auto gen=d->sourceGeneration;d->watchedWrites.insert(k);d->watched.insert(k);d->revision++;d->api("/me/personal-library/watched","PUT",{{"ref",QJsonObject::fromVariantMap(d->reference(item))}},[this,k,scope,gen](int status,QJsonDocument doc){if(!d->sourceValid(scope,gen))return;d->watchedWrites.remove(k);if(status<200||status>=300||!doc.object()["ok"].toBool())d->watched.remove(k);d->revision++;d->resolveFavorites();});}
void DesktopRepository::loadEpg(QVariantMap item){
    if(item.value("kind")!="live")return;
    const auto ticket=++d->epgSelection,auth=d->authGeneration,generation=d->sourceGeneration;const auto scope=d->currentScope;
    auto current=[this,ticket,auth,generation,scope]{return ticket==d->epgSelection&&d->apiContextValid(auth,generation,scope);};
    d->epgRows.clear();d->programmeStatus="loading";d->changed();
    d->canonical(item,[this,current](QVariantMap verified){if(!current())return;if(verified.isEmpty()){d->programmeStatus="failed";d->changed();return;}
        d->providerRequest("get_short_epg",verified.value("id").toString(),[this,current](int status,QJsonDocument doc){if(!current())return;
            try{if(status!=200)throw std::runtime_error("epg");d->epgRows=Catalog::epg(doc.object());d->programmeStatus="ready";}catch(...){d->epgRows.clear();d->programmeStatus="failed";}d->changed();
        });
    });
}
void DesktopRepository::chooseWelcome(bool monthly,int users){if(!welcomeVisible()||d->working||!QList<int>{1,2}.contains(users))return;d->working=true;d->changed();const auto analyticsTicket=d->analyticsEpoch;d->api("/me/welcome-offer/choice","POST",{{"choice",monthly?"monthly":"trial"}},[this,monthly,users,analyticsTicket](int status,QJsonDocument doc){d->working=false;if(status!=200||!d->installWelcome(doc.object())||welcomeVisible()){d->fail(QString::fromUtf8("Seçimin kaydedilemedi. Yeniden dene."));return;}recordAnalytics(monthly?"welcome_offer_select":"trial_select",monthly?QVariantMap{{"offer_id","welcome-monthly-50-v1"},{"package_users",users}}:QVariantMap{},analyticsTicket);d->changed();if(monthly&&QDesktopServices::openUrl(QUrl(QString("https://flixify.vip/paketler?welcome=1&users=%1&from=windows").arg(users))))recordAnalytics("package_open",{{"package_users",users}},analyticsTicket);d->refreshAccount(false);});}
void DesktopRepository::openWebsite(QString destination){static const QHash<QString,QString> paths{{"account","/ayarlar"},{"register","/kayit-ol"},{"packages","/paketler?from=windows"},{"support","/iletisim"},{"downloads","/indir"}};if(paths.contains(destination)&&QDesktopServices::openUrl(QUrl("https://flixify.vip"+paths.value(destination)))&&destination=="packages")recordAnalytics("package_open");}
void DesktopRepository::setPosterSoundEnabled(bool enabled){d->sound=enabled;QSettings preferences((d->options.storageDirectory.isEmpty()?defaultStorage():d->options.storageDirectory)+"/preferences.ini",QSettings::IniFormat);preferences.setValue("posterSoundEnabled",enabled);d->changed();}
void DesktopRepository::setAnalyticsConsent(bool accepted){if(d->analytics->choice()==(accepted?"accepted":"rejected"))return;d->analyticsEpoch++;d->searchMeasurementPending=false;d->analyticsScreen.clear();d->analytics->setConsent(accepted);if(accepted)d->screen(d->analyticsPlayerVisible?"player":authenticated()?d->currentRoute:"login");}
quint64 DesktopRepository::analyticsGeneration()const{return d->analyticsEpoch;}
qint64 DesktopRepository::analyticsMonotonicNow()const{return d->options.analyticsClock();}
void DesktopRepository::setAnalyticsPlayerVisible(bool visible){if(d->analyticsPlayerVisible==visible)return;d->analyticsPlayerVisible=visible;if(!visible&&d->progressChanged){d->progressChanged=false;if(d->currentRoute=="home")d->rebuild();}d->screen(visible?"player":d->currentRoute);}
void DesktopRepository::recordAnalytics(QString event,QVariantMap values,quint64 expectedGeneration){if(expectedGeneration&&expectedGeneration!=d->analyticsEpoch)return;d->analytics->record(event,std::move(values));}

QVariantList DesktopRepository::pageItems(int page) const {
    constexpr int capacity=36;
    if (page < 1 || qint64(page-1)*capacity >= d->filtered.size()) return {};
    return d->filtered.mid((page-1)*capacity,capacity);
}

bool DesktopRepository::isWatched(QVariantMap item) const {
    return !d->currentScope.isEmpty() && item.value("scope")==d->currentScope &&
           d->watched.contains(Catalog::key(item));
}

void DesktopRepository::cancelQuickSearch() {
    ++d->quickTicket;
    d->quickResults.clear();
}

QVariantList DesktopRepository::searchItems(int offset) const {
    if(offset < 0 || offset >= d->quickResults.size()) return {};
    return d->quickResults.mid(offset,36);
}

void DesktopRepository::quickSearch(QString query) {
    cancelQuickSearch();
    if(!d->session.valid() || d->currentScope.isEmpty()) return;
    query=query.left(256);
    const auto ticket=d->quickTicket,epoch=d->analyticsEpoch;
    const auto rows=d->currentRoute=="account"?d->all():d->routeRows();
    const auto category=d->selectedCategory,country=d->selectedCountry;
    auto *watcher=new QFutureWatcher<QVariantList>(this);
    connect(watcher,&QFutureWatcher<QVariantList>::finished,this,[this,watcher,query,ticket,epoch]{
        watcher->deleteLater();
        if(ticket!=d->quickTicket) return;
        d->quickResults=watcher->result();
        if(!query.trimmed().isEmpty())
            recordAnalytics("search",{{"query_length",query.size()},{"result_count",d->quickResults.size()}},epoch);
        emit searchResolved(query,int(d->quickResults.size()));
    });
    watcher->setFuture(QtConcurrent::run([rows,category,country,query]{
        if(query.trimmed().isEmpty() && category.isEmpty() && country.isEmpty()) return rows.mid(0,5);
        const auto matches=Catalog::filter(rows,query,category,country);
        return query.trimmed().isEmpty()?matches.mid(0,5):matches;
    }));
}
