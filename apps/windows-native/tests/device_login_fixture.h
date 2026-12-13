#pragma once

#include <QImage>
#include <QJsonObject>

namespace DeviceLoginFixture {
inline QJsonObject emailChallenge() {
    return {
        {"delivery", "accepted"},
        {"challengeId", "00000000-0000-0000-0000-000000000003"},
        {"challengeSecret", QString(43, 'b')},
        {"maskedEmail", "v***@example.test"},
        {"expiresInSeconds", 300},
        {"resendAfterSeconds", 30}
    };
}

inline QJsonObject challenge() {
    // Test-only QR (Segno 3-M, scale 6, quiet zone 4) for the fixture URI below.
    // BCDF-GHJK belongs only to the loopback server. Scanning is not an approval.
    const auto qr = QStringLiteral(
        "iVBORw0KGgoAAAANSUhEUgAAAN4AAADeAQAAAAB6HIMaAAABS0lEQVR42u2YwQ3DMAwDhXoAj+TVNVIGEKCKot2+"
        "2m9ZIEYeifUhlAtFx/LzCruLd1G3aFgrrzXS625ceB5VfNiX9Ysi1JawkhpmAamrLm6Kqr2OyL4p5dVqdbXs8PT/"
        "UFu4zmR7pdV2V/GhJRorzi09gejuJgt7Atdpqb/tTZXb7beXRaPbVKj2tr+vMBiCTScGQ1gt5kJCammmIcj2tt4+"
        "dE5ACzfDjgtzC2gJcGAHHZZVi6EAhWaTMGhziyy2OHapXNkTwl5ZcW3l6cJqd04AD7MZEO5t+5U3q+0JJ5LJzrLs"
        "cEs3YGaQnrwNwNgBwZW5HTjmLE6HmPtoJp7BEBUgFcQqJ0bm2yYWA2LsZC59dmA8GMccUvtcRisoHsS5PQbrHcVX"
        "Z111tR0aQUK8Zpzyv5r2BCpXzrf7zNtDIZgYhWfZ/evyLv5b8Ql/GRtNQYcb+QAAAABJRU5ErkJggg==");
    return {
        {"requestId", "00000000-0000-0000-0000-000000000002"},
        {"deviceSecret", QString(43, 'a')},
        {"userCode", "BCDF-GHJK"},
        {"verificationUri", "https://flixify.vip/cihaz"},
        {"verificationUriComplete", "https://flixify.vip/cihaz?code=BCDF-GHJK"},
        {"qrPngBase64", qr},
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
