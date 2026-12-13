import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Popup {
    id: picker
    objectName: "categoryPopup"
    property bool countries: false
    property var rows: []
    property int total: 0
    property string selection: ""
    property Item trigger
    signal choose(string id)
    parent: Overlay.overlay
    width: Math.min(countries ? 182 : 430, parent.width - 42)
    readonly property real anchorY: trigger ? trigger.mapToItem(parent, 0, trigger.height).y + 4 : 0
    height: Math.min(countries ? Math.max(44, rows.length * 27 + 43) : 465,
                     parent.height - (countries ? anchorY + 14 : 42))
    x: countries ? Math.min(parent.width - width - 12, trigger.mapToItem(parent, trigger.width, 0).x - width)
                 : Math.round((parent.width - width) / 2)
    y: countries ? anchorY : Math.round((parent.height - height) / 2)
    modal: !countries
    focus: true
    padding: countries ? 7 : 22
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
    Overlay.modal: Rectangle { color: "#8a000000" }
    background: Rectangle {
        color: "#1c1a1d"
        radius: picker.countries ? 12 : 23
        border.color: "#40ffffff"
    }
    function simplify(value) {
        return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g,"i")
    }
    function pickCurrent() {
        if (list.currentIndex >= 0 && list.currentIndex < list.count)
            choose(list.model[list.currentIndex].id)
    }
    onOpened: {
        search.clear()
        list.positionViewAtBeginning()
        if (countries)
            list.forceActiveFocus()
        else
            search.forceActiveFocus()
    }
    onClosed: search.clear()
    contentItem: ColumnLayout {
        spacing: 14
        RowLayout {
            visible: !picker.countries
            Layout.fillWidth: true
            Text {
                Layout.fillWidth: true
                text: "Kategoriler"
                color: "#f9f6f3"
                font.pixelSize: 26
                font.weight: Font.DemiBold
                font.letterSpacing: -0.8
                Accessible.role: Accessible.Heading
            }
            CatalogButton {
                label: "Kapat"
                glyph: "close"
                implicitHeight: 30
                onClicked: picker.close()
            }
        }
        CatalogSearch {
            id: search
            visible: !picker.countries
            Layout.fillWidth: true
            dark: true
            placeholderText: "Kategori ara"
            onAccepted: picker.pickCurrent()
            Keys.onDownPressed: {
                list.forceActiveFocus()
                list.currentIndex = 0
            }
        }
        ListView {
            id: list
            objectName: "categoryList"
            Layout.fillWidth: true
            Layout.fillHeight: true
            boundsBehavior: Flickable.StopAtBounds
            clip: true
            reuseItems: true
            keyNavigationEnabled: true
            ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }
            Keys.onReturnPressed: picker.pickCurrent()
            Keys.onEnterPressed: picker.pickCurrent()
            Keys.onSpacePressed: picker.pickCurrent()
            model: {
                const all = {id: "", title: picker.countries ? "Tüm ülkeler" : "Tümü", count: picker.total}
                const query = picker.simplify(search.text.trim())
                const values = Array.from(picker.rows)
                return query && !picker.countries ? values.filter(row => picker.simplify(row.title).includes(query)) : [all].concat(values)
            }
            Text {
                visible: list.count === 0
                anchors.centerIn: parent
                text: "Kategori bulunamadı"
                color: "#b8b1b6"
                font.pixelSize: 13
            }
            delegate: Button {
                id: option
                required property var modelData
                readonly property bool current: modelData.id === picker.selection
                readonly property bool marked: hovered || (list.activeFocus && ListView.isCurrentItem)
                width: ListView.view.width
                height: picker.countries ? 27 : 40
                padding: 0
                horizontalPadding: 9
                hoverEnabled: true
                focusPolicy: Qt.NoFocus
                Accessible.name: modelData.title
                Accessible.checkable: true
                Accessible.checked: current
                onClicked: picker.choose(modelData.id)
                background: Rectangle {
                    radius: 6
                    color: option.marked ? (picker.countries ? "#bd263c" : "#363337") : "transparent"
                    Rectangle {
                        visible: !picker.countries
                        width: parent.width - 12
                        height: 1
                        anchors.right: parent.right
                        anchors.bottom: parent.bottom
                        color: "#1fffffff"
                    }
                }
                contentItem: RowLayout {
                    spacing: 9
                    Text {
                        Layout.fillWidth: true
                        text: option.modelData.title
                        textFormat: Text.PlainText
                        color: "#f9f6f3"
                        font.pixelSize: 13
                        font.weight: Font.Medium
                        elide: Text.ElideRight
                    }
                    Text {
                        visible: !picker.countries
                        text: Number(option.modelData.count || 0).toLocaleString(Qt.locale("tr_TR"), "f", 0)
                        color: "#b8b1b6"
                        font.pixelSize: 13
                    }
                    MacIcon {
                        visible: option.current
                        name: "check"
                        size: 14
                    }
                }
            }
        }
    }
}
