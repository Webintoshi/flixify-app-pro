#pragma once

#include <QRegularExpression>
#include <QUrl>

namespace ProviderAccess {
// Matches the single source issued to native clients by /me/provider-session.
// This exception never applies to the account API, arbitrary hosts, or artwork.
inline const QString boundOrigin = QStringLiteral("http://tv.flixify.vip:8080");

inline bool sameOrigin(const QUrl &url, const QUrl &origin) {
    return url.isValid() && !url.host().isEmpty() && url.userInfo().isEmpty() &&
           url.scheme() == origin.scheme() && url.authority() == origin.authority();
}

inline bool boundStream(const QUrl &url) {
    if (!sameOrigin(url, QUrl(boundOrigin)) || url.hasQuery() || url.hasFragment()) return false;
    static const QRegularExpression path(QStringLiteral(
        R"(^/(live|movie|series)/(?!\.{1,2}/)[^/]+/(?!\.{1,2}/)[^/]+/[1-9][0-9]{0,14}\.(ts|m3u8|mp4|mkv|avi)$)"));
    return path.match(url.path(QUrl::FullyEncoded)).hasMatch();
}
}
