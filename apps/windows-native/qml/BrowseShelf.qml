import QtQuick
import QtQuick.Controls

Column {
    id: shelf
    property var dataRow: ({})
    property var browser
    property bool channels: dataRow.items && dataRow.items.length > 0 && dataRow.items[0].kind === "live"
    spacing: 12
    Row {
        width: parent.width
        spacing: 4
        Text {
            width: parent.width - 60
            text: shelf.dataRow.title || ""
            color: "#f9f6f3"
            textFormat: Text.PlainText
            font.pixelSize: 21
            font.weight: Font.DemiBold
            font.letterSpacing: -0.45
            elide: Text.ElideRight
            Accessible.role: Accessible.Heading
        }
        CatalogButton {
            visible: row.contentWidth > row.width
            glyph: "prev"
            glyphSize: 14
            implicitHeight: 24
            label: shelf.dataRow.title + ", önceki"
            enabled: !row.atXBeginning
            onClicked: row.advance(-1)
        }
        CatalogButton {
            visible: row.contentWidth > row.width
            glyph: "next"
            glyphSize: 14
            implicitHeight: 24
            label: shelf.dataRow.title + ", sonraki"
            enabled: !row.atXEnd
            onClicked: row.advance(1)
        }
    }
    ListView {
        id: row
        width: parent.width
        height: shelf.channels ? 167 : 273
        orientation: ListView.Horizontal
        model: shelf.dataRow.items ? shelf.dataRow.items.slice(0, 18) : []
        spacing: 15
        clip: true
        reuseItems: true
        cacheBuffer: 0 // Prevent background incubation while a session is being replaced.
        boundsBehavior: Flickable.StopAtBounds
        keyNavigationEnabled: true
        ScrollBar.horizontal: ScrollBar { policy: ScrollBar.AsNeeded }
        function advance(direction) {
            const jump = Math.max(1, Math.floor(width / (shelf.channels ? 189 : 157)) - 1)
            const left = indexAt(contentX + 14, 8)
            const current = left < 0 ? Math.round(contentX / (shelf.channels ? 189 : 157)) : left
            positionViewAtIndex(Math.min(count - 1, Math.max(0, current + direction * jump)), ListView.Beginning)
        }
        delegate: MediaCard {
            id: card
            required property var modelData
            media: modelData
            inShelf: true
            onInspect: value => shelf.browser.inspect(value)
            onFocused: shelf.browser.notifyFocus(card)
            onOptions: (item, anchor, point) => shelf.browser.openOptions(item, anchor, point)
        }
    }
}
