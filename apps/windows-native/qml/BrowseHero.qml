import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Rectangle {
    id: hero
    objectName: "catalogHero"
    property var items: []
    property int selected: 0
    readonly property var media: items[selected] || items[0] || ({})
    readonly property string keys: items.map(item => item.kind + ":" + item.id).join("|")
    readonly property bool wide: width >= 760
    readonly property bool favorite: {
        repository.libraryRevision
        return !!media.id && repository.isFavorite(media)
    }
    signal inspect(var media)
    signal focused
    onKeysChanged: selected = 0
    function move(step) {
        if (items.length < 2) return
        selected = (selected + step + items.length) % items.length
        focused()
    }

    height: 272
    radius: 14
    clip: true
    color: "#181312"
    Artwork {
        anchors.right: parent.right
        width: parent.width * 0.62
        height: parent.height
        radius: 0
        feature: true
        source: hero.media.artworkURL || ""
        title: hero.media.title || ""
    }
    Rectangle {
        anchors.fill: parent
        gradient: Gradient {
            orientation: Gradient.Horizontal
            GradientStop { position: 0.28; color: "#181312" }
            GradientStop { position: 0.40; color: "#f7181312" }
            GradientStop { position: 0.55; color: "#ab181312" }
            GradientStop { position: 0.82; color: "#05181312" }
        }
    }
    Rectangle {
        anchors.fill: parent
        gradient: Gradient {
            GradientStop { position: 0.5; color: "transparent" }
            GradientStop { position: 1; color: "#52000000" }
        }
    }
    CatalogCorners { rounding: hero.radius }

    Column {
        anchors.left: parent.left
        anchors.bottom: parent.bottom
        anchors.margins: hero.wide ? 32 : 23
        width: hero.width * (hero.wide ? 0.52 : 0.61)
        spacing: hero.wide ? 13 : 10
        Text {
            width: parent.width
            text: [hero.media.kind === "series" ? "Dizi" : "Film", hero.media.releaseYear > 0 ? hero.media.releaseYear : "", hero.media.categoryName].filter(Boolean).join("  ·  ")
            textFormat: Text.PlainText
            color: "#d6f9f6f3"
            font.pixelSize: 12
            font.weight: Font.DemiBold
            elide: Text.ElideRight
        }
        Text {
            width: parent.width
            text: hero.media.title || ""
            textFormat: Text.PlainText
            color: "#f9f6f3"
            font.family: "Georgia"
            font.pixelSize: hero.wide ? 46 : 34
            font.letterSpacing: hero.wide ? -1.7 : -0.9
            font.weight: Font.Bold
            fontSizeMode: Text.HorizontalFit
            minimumPixelSize: hero.wide ? 30 : 25
            wrapMode: Text.Wrap
            maximumLineCount: synopsis.visible ? 2 : 3
            elide: Text.ElideRight
            Accessible.role: Accessible.Heading
        }
        Text {
            id: synopsis
            width: parent.width
            visible: text.length > 0
            text: hero.media.description || ""
            textFormat: Text.PlainText
            color: "#c7f9f6f3"
            font.pixelSize: hero.wide ? 14 : 13
            wrapMode: Text.Wrap
            maximumLineCount: 2
            elide: Text.ElideRight
        }
        Row {
            spacing: 14
            topPadding: 5
            CatalogButton {
                text: "İzle"
                glyph: "play"
                glyphSize: 14
                typeSize: 14
                typeWeight: Font.DemiBold
                fill: "#bd263c"
                height: 39
                rounding: 9
                horizontalPadding: 19
                onClicked: repository.playItem(hero.media)
            }
            CatalogButton {
                text: "İncele"
                typeWeight: Font.DemiBold
                horizontalPadding: 0
                height: 39
                onClicked: hero.inspect(hero.media)
            }
            CatalogButton {
                glyph: hero.favorite ? "heart-fill" : "heart"
                glyphSize: 16
                label: hero.favorite ? "Favorilerden çıkar" : "Favorilere ekle"
                width: 34
                height: 34
                y: 2
                fill: "#1cf9f6f3"
                rounding: 17
                onClicked: repository.toggleFavorite(hero.media)
            }
        }
    }
    Rectangle {
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        anchors.margins: hero.wide ? 24 : 16
        visible: hero.items.length > 1
        width: carousel.implicitWidth + 4
        height: 32
        radius: 16
        color: "#ad000000"
        RowLayout {
            id: carousel
            anchors.centerIn: parent
            spacing: 3
            CatalogButton {
                label: "Önceki içerik"
                glyph: "prev"
                glyphSize: 13
                implicitHeight: 28
                rounding: 14
                onClicked: hero.move(-1)
            }
            Text {
                text: (hero.selected + 1) + " / " + hero.items.length
                color: "#f9f6f3"
                font.pixelSize: 11
                font.weight: Font.Medium
            }
            CatalogButton {
                label: "Sonraki içerik"
                glyph: "next"
                glyphSize: 13
                implicitHeight: 28
                rounding: 14
                onClicked: hero.move(1)
            }
        }
    }
}
