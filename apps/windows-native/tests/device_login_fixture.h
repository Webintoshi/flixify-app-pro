#pragma once

#include <QBuffer>
#include <QImage>
#include <QJsonObject>

namespace DeviceLoginFixture {
inline QJsonObject challenge() {
    QImage image(128, 128, QImage::Format_RGB32);
    image.fill(Qt::white);
    QByteArray png;
    QBuffer buffer(&png);
    buffer.open(QIODevice::WriteOnly);
    image.save(&buffer, "PNG");
    return {
        {"requestId", "00000000-0000-0000-0000-000000000002"},
        {"deviceSecret", QString(43, 'a')},
        {"userCode", "BCDF-GHJK"},
        {"verificationUri", "https://flixify.vip/cihaz"},
        {"verificationUriComplete", "https://flixify.vip/cihaz?code=BCDF-GHJK"},
        {"qrPngBase64", QString::fromLatin1(png.toBase64())},
        {"expiresAt", "2099-01-01T00:00:00.000Z"},
        {"expiresInSeconds", 180},
        {"intervalSeconds", 2}
    };
}

inline QJsonObject session(const QString &account = "account", const QString &suffix = "TEST",
                           const QString &access = "fixture-access", const QString &refresh = "fixture-refresh") {
    return {{"accessToken", access}, {"refreshToken", refresh}, {"user", QJsonObject{{"id", account}, {"codeSuffix", suffix}}}};
}

inline QJsonObject authorized(const QJsonObject &session) {
    return {{"status", "authorized"}, {"session", session}};
}
}
