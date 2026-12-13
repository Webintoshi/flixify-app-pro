import QtQuick
import QtQuick.Controls

Menu {
    id: actions
    property var media: ({})
    signal inspect(var media)
    readonly property bool marked: {
        repository.libraryRevision
        return !!media.id && repository.isFavorite(media)
    }
    width: 196
    padding: 6
    margins: 8
    background: Rectangle {
        color: "#211f22"
        border.color: "#36ffffff"
        radius: 10
    }
    component Command: MenuItem {
        id: entry
        required property string glyph
        implicitHeight: 34
        padding: 0
        Accessible.name: text
        background: Rectangle {
            radius: 6
            color: entry.highlighted ? "#bd263c" : "transparent"
        }
        contentItem: Row {
            spacing: 9
            leftPadding: 9
            MacIcon {
                anchors.verticalCenter: parent.verticalCenter
                size: 15
                name: entry.glyph
            }
            Text {
                text: entry.text
                font.pixelSize: 13
                color: "#f9f6f3"
                anchors.verticalCenter: parent.verticalCenter
            }
        }
    }
    Command {
        text: "İzle"
        glyph: "play"
        onTriggered: repository.playItem(actions.media)
    }
    Command {
        objectName: "catalogInspectAction"
        text: "İncele"
        glyph: "info"
        onTriggered: actions.inspect(actions.media)
    }
    Command {
        text: actions.marked ? "Favorilerden çıkar" : "Favorilere ekle"
        glyph: actions.marked ? "heart-fill" : "heart"
        onTriggered: repository.toggleFavorite(actions.media)
    }
}
