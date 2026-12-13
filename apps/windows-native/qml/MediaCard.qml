import QtQuick
import QtQuick.Controls

FocusScope {
    id: card
    property var media: ({})
    readonly property bool channel: media.kind === "live"
    property bool row: false
    property bool inShelf: false
    property bool favorite: {
        repository.libraryRevision
        return !!media.id && repository.isFavorite(media)
    }
    readonly property string heading: media.title || "İçerik"
    readonly property bool highlighted: play.hovered || play.visualFocus
    readonly property string favoriteLabel: favorite ? "Favorilerden çıkar" : "Favorilere ekle"
    signal inspect(var media)
    signal focused
    signal options(var media, Item anchor, point position)
    implicitWidth: row ? 290 : channel ? 174 : 142
    implicitHeight: row ? Math.max(59, captions.height + 20) : artwork.height + 9 + captions.height
    Accessible.name: heading

    function showOptions() {
        card.options(media, card, Qt.point(width - 22, height - 8))
    }

    Button {
        id: play
        objectName: (card.inShelf ? "shelf-" : "") + "inspect-" + card.media.kind + "-" + card.media.id
        width: card.row ? card.width - 34 : card.width
        height: card.height
        focus: true
        hoverEnabled: true
        padding: 0
        focusPolicy: Qt.StrongFocus
        background: Item {}
        contentItem: Item {}
        Accessible.name: card.heading
        Accessible.description: card.media.kind === "series" ? "Sezon ve bölümleri aç" : card.channel ? "Canlı yayını aç" : "İzle"
        onClicked: {
            if (card.media.kind === "series")
                card.inspect(card.media)
            else
                repository.playItem(card.media)
        }
        onHoveredChanged: if (hovered) card.focused()
        onActiveFocusChanged: if (activeFocus) card.focused()
        Keys.onPressed: event => {
            if (event.key === Qt.Key_Menu || (event.key === Qt.Key_F10 && (event.modifiers & Qt.ShiftModifier))) {
                card.showOptions()
                event.accepted = true
            } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
                play.click()
                event.accepted = true
            }
        }
        TapHandler {
            acceptedButtons: Qt.RightButton
            onTapped: eventPoint => card.options(card.media, card, eventPoint.position)
        }
        Artwork {
            id: artwork
            width: card.row ? 55 : play.width
            height: card.row ? 39 : Math.round(width / (card.channel ? 1.8 : 0.7))
            y: card.row ? Math.round((play.height - height) / 2) : 0
            radius: card.row ? 6 : 8
            source: card.media.artworkURL || ""
            title: card.heading
            landscape: card.channel
            fallbackIcon: card.channel ? "live" : card.media.kind === "series" ? "series" : "movie"

            Rectangle {
                anchors.fill: parent
                radius: parent.radius
                color: card.row ? "#99000000" : "#33000000"
                opacity: card.highlighted ? 1 : 0
                Behavior on opacity { NumberAnimation { duration: 110; easing.type: Easing.OutQuad } }
                Rectangle {
                    anchors.centerIn: parent
                    width: card.row ? 26 : 44
                    height: width
                    radius: width / 2
                    color: card.row ? "transparent" : "#a6000000"
                    MacIcon {
                        anchors.centerIn: parent
                        name: "play"
                        size: card.row ? 14 : 20
                        color: "white"
                    }
                }
            }
            Rectangle {
                anchors.top: parent.top
                anchors.right: parent.right
                anchors.margins: 6
                visible: card.favorite && !card.row
                width: 25
                height: 25
                radius: width / 2
                color: "#c2000000"
                MacIcon {
                    anchors.centerIn: parent
                    name: "heart-fill"
                    size: 12
                    color: "#f9f6f3"
                }
            }
            Rectangle {
                anchors.fill: parent
                radius: parent.radius
                color: "transparent"
                border.width: 2
                border.color: "#f9f6f3"
                visible: play.visualFocus
            }
        }
        Column {
            id: captions
            x: card.row ? artwork.width + 12 : 0
            y: card.row ? Math.round((play.height - height) / 2) : artwork.height + 9
            width: Math.max(0, play.width - x - (card.row ? 4 : 23))
            spacing: card.row ? 4 : 3
            Text {
                width: parent.width
                text: card.heading
                textFormat: Text.PlainText
                color: "#f9f6f3"
                font.pixelSize: 14
                font.weight: Font.DemiBold
                maximumLineCount: 2
                wrapMode: Text.Wrap
                elide: Text.ElideRight
            }
            Text {
                width: parent.width
                text: {
                    const item = card.media
                    if (card.row)
                        return [item.liveCategoryTitle || item.categoryName || "Canlı TV", item.countryTitle].filter(Boolean).join("  ·  ")
                    const kind = ({live:"Canlı TV", series:"Dizi", episode:"Bölüm", movie:"Film"})[item.kind]
                    return (kind || "İçerik") + (item.releaseYear > 0 ? "  ·  " + item.releaseYear : "")
                }
                textFormat: Text.PlainText
                font.pixelSize: 11
                color: "#b8b1b6"
                elide: Text.ElideRight
            }
        }
    }
    CatalogButton {
        anchors.right: parent.right
        y: card.row ? Math.round((card.height - height) / 2) : card.height - height + 3
        width: card.row ? 30 : 22
        height: card.row ? 32 : 25
        glyph: card.row ? (card.favorite ? "heart-fill" : "heart") : "more"
        glyphSize: card.row ? 15 : 16
        ink: !card.row || card.favorite || hovered ? "#ff5261" : "#b8b1b6"
        label: card.heading + " " + (card.row ? card.favoriteLabel : "seçenekleri")
        onClicked: {
            if (card.row)
                repository.toggleFavorite(card.media)
            else
                card.showOptions()
        }
    }
    Rectangle {
        visible: card.row
        anchors.bottom: parent.bottom
        width: parent.width
        height: 1
        color: "#17f9f6f3"
    }
}
