import QtQuick

Grid {
    id: grid
    property var entries: []
    property var browser
    readonly property bool channels: entries.length > 0 && entries.every(item => item.kind === "live")
    columnSpacing: channels ? 28 : 16
    rowSpacing: channels ? 0 : 20
    columns: Math.max(1, Math.floor((width + columnSpacing) / ((channels ? 290 : 128) + columnSpacing)))
    readonly property int tileWidth: Math.max(1, Math.floor((width + columnSpacing) / columns - columnSpacing))

    Repeater {
        model: grid.entries
        delegate: MediaCard {
            id: tile
            required property var modelData
            required property int index
            media: modelData
            row: grid.channels
            width: grid.tileWidth
            onInspect: value => grid.browser.inspect(value)
            onFocused: grid.browser.notifyFocus(tile)
            onOptions: (item, anchor, point) => grid.browser.openOptions(item, anchor, point)
            Keys.onPressed: event => {
                let offset = 0
                switch (event.key) {
                case Qt.Key_Left: offset = -1; break
                case Qt.Key_Right: offset = 1; break
                case Qt.Key_Up: offset = -grid.columns; break
                case Qt.Key_Down: offset = grid.columns; break
                default: return
                }
                const next = tiles.itemAt(index + offset)
                if (next) {
                    next.forceActiveFocus(Qt.TabFocusReason)
                    event.accepted = true
                }
            }
        }
        id: tiles
    }
}
