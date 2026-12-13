import QtQuick

Rectangle {
    id: art
    property string source: ""
    property bool landscape: false
    property string title: ""
    property color cornerColor: "#100f11"
    property bool feature: false
    property string fallbackIcon: landscape ? "live" : "movie"
    color: landscape && source ? "#ffffff" : "#1c1a1d"
    radius: 8
    clip: true
    Image {
        id: image
        anchors.fill: parent
        source: art.landscape || art.feature ? art.source : art.source.replace(
            /^https:\/\/image\.tmdb\.org\/t\/p\/(original|w400|w500|w600_and_h900_bestv2|w780|w1280)\/([^/?#]+)$/,
            "https://image.tmdb.org/t/p/w342/$2")
        asynchronous: true
        cache: true
        fillMode: art.landscape ? Image.PreserveAspectFit : Image.PreserveAspectCrop
        sourceSize.width: art.landscape ? 192 : art.feature ? 1400 : 342
        sourceSize.height: art.landscape ? 192 : art.feature ? 1400 : 512
        visible: status === Image.Ready
    }
    MacIcon {
        anchors.centerIn: parent
        visible: !image.visible
        size: Math.max(1, Math.min(32, art.width * 0.50, art.height * 0.52))
        name: art.fallbackIcon
        color: art.landscape && art.source ? "#817980" : "#b8b1b6"
    }
    CatalogCorners {
        visible: image.visible && art.radius > 0
        rounding: art.radius
        cornerColor: art.cornerColor
    }
}
