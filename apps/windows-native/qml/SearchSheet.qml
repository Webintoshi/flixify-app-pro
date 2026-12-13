import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Popup {
    id: sheet
    objectName: "quickSearchDialog"
    parent: Overlay.overlay
    anchors.centerIn: parent
    width: Math.min(560,parent.width-48)
    height: Math.min(470,parent.height-48)
    modal: true
    padding: 24
    focus: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
    Overlay.modal: Rectangle { color: "#86000000" }
    background: Rectangle { radius: 17; color: "#1c1a1d"; border.color: "#36ffffff" }
    property var results: []
    property int total: 0
    property bool loading: false
    property bool submitted: false
    readonly property int revision: repository.browseRevision
    readonly property bool hasQuery: !!field.text.trim()
    onRevisionChanged: if (opened) lookup()
    onOpened: {
        field.clear()
        field.forceActiveFocus()
        lookup()
    }
    onClosed: {
        debounce.stop()
        repository.cancelQuickSearch()
        field.clear()
        results=[]
        submitted=false
        loading=false
    }
    function lookup() {
        debounce.stop()
        repository.cancelQuickSearch()
        submitted=false
        results=[]
        total=0
        loading=true
        if(hasQuery) debounce.restart()
        else repository.quickSearch("")
    }
    function activate(index) {
        if(loading) { submitted=true; return }
        const media = results[Math.max(0,index)]
        if (!media) return
        close()
        repository.playItem(media)
    }
    function extend() {
        if (!loading && results.length<total) results=results.concat(repository.searchItems(results.length))
    }
    Timer {
        id: debounce
        interval: 120
        onTriggered: repository.quickSearch(field.text)
    }
    Connections {
        target: repository
        function onSearchResolved(value,count) {
            if (!sheet.opened || value!==(sheet.hasQuery ? field.text : "")) return
            sheet.total=count
            sheet.results=repository.searchItems(0)
            sheet.loading=false
            list.currentIndex=-1
            list.positionViewAtBeginning()
            if (sheet.submitted && sheet.hasQuery) sheet.activate(0)
        }
    }
    contentItem: ColumnLayout {
        spacing: 0
        RowLayout {
            Layout.fillWidth: true
            Layout.bottomMargin: 16
            Text {
                text: "Ara"
                color: "#f9f6f3"
                font.pixelSize: 27
                font.weight: Font.DemiBold
                font.letterSpacing: -0.8
                Layout.fillWidth: true
            }
            ActionButton {
                symbol: "×"
                accessibleLabel: "Kapat"
                quiet: true
                Layout.preferredWidth: 30
                Layout.preferredHeight: 30
                onClicked: sheet.close()
            }
        }
        TextField {
            id: field
            objectName: "quickSearchInput"
            Layout.fillWidth: true
            Layout.preferredHeight: 48
            leftPadding: 46
            rightPadding: 42
            placeholderText: "Film, dizi veya kanal ara"
            placeholderTextColor: "#a59fa5"
            Accessible.name: placeholderText
            maximumLength: 256
            selectByMouse: true
            font.pixelSize: 18
            color: "#f9f6f3"
            background: Rectangle {
                radius: 8
                color: "#100f11"
                border.color: field.activeFocus ? "#6bf9f6f3" : "#29f9f6f3"
            }
            MacIcon {
                anchors.left: parent.left
                anchors.leftMargin: 14
                anchors.verticalCenter: parent.verticalCenter
                name: "search"; color: "#b8b1b6";size: 20
            }
            ActionButton {
                visible: !!field.text
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                width: 38
                quiet: true
                symbol: "×"
                accessibleLabel: "Aramayı temizle"
                onClicked: {field.clear();field.forceActiveFocus();sheet.lookup()}
            }
            onTextEdited: sheet.lookup()
            onAccepted: sheet.activate(list.currentIndex)
            Keys.onEscapePressed: sheet.close()
            Keys.onDownPressed: {
                if(list.currentIndex+1>=sheet.results.length) sheet.extend()
                if(list.currentIndex+1<sheet.results.length) list.currentIndex++
            }
            Keys.onUpPressed: if(list.currentIndex>0) list.currentIndex--
        }
        Text {
            Layout.topMargin: 18
            Layout.bottomMargin: 8
            text: (repository.route==="account" ? "Katalog" : repository.sectionTitle) +
                  (sheet.hasQuery && !sheet.loading ? "  ·  "+sheet.total.toLocaleString(Qt.locale("tr_TR"),"f",0)+" sonuç" : "")
            color: "#b8b1b6"
            font.pixelSize: 12
            font.weight: Font.DemiBold
        }
        Rectangle { color: "#1fffffff"; implicitHeight: 1; Layout.fillWidth: true }
        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true
            Column {
                visible: !sheet.results.length
                anchors.centerIn: parent
                spacing: 10
                MacIcon {
                    anchors.horizontalCenter: parent.horizontalCenter
                    name: "search";color: "#b8b1b6";size: 26
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    font.pixelSize: 20; font.weight: Font.Bold; color: "#f9f6f3"
                    text: sheet.loading ? "Aranıyor…" : sheet.hasQuery ? "Sonuç bulunamadı" : "Aramaya başla"
                }
                Text {
                    visible: !sheet.loading
                    anchors.horizontalCenter: parent.horizontalCenter
                    font.pixelSize: 13; color: "#b8b1b6"
                    text: sheet.hasQuery ? "Başka bir içerik adıyla tekrar deneyebilirsin." : "Aramak istediğin içeriğin adını yaz."
                }
            }
            ListView {
                id: list
                objectName: "quickSearchResults"
                anchors.fill: parent
                anchors.topMargin: 5
                model: sheet.results
                clip: true
                boundsBehavior: Flickable.StopAtBounds
                ScrollBar.vertical: ScrollBar {}
                onContentYChanged: if (contentY>0 && contentY+height >= contentHeight-80) sheet.extend()
                delegate: Button {
                    id: result
                    required property var modelData
                    required property int index
                    width: ListView.view.width-10
                    height: 56
                    padding: 5
                    hoverEnabled: true
                    focusPolicy: Qt.NoFocus
                    Accessible.name: modelData.title
                    onClicked: sheet.activate(index)
                    background: Rectangle {radius: 6; color: result.ListView.isCurrentItem ? "#44353d" : result.hovered ? "#282529" : "transparent"}
                    contentItem: RowLayout {
                        spacing: 12
                        Artwork {
                            source: result.modelData.artworkURL || ""
                            title: result.modelData.title
                            landscape: result.modelData.kind==="live"
                            cornerColor: "#1c1a1d"
                            Layout.preferredWidth: 39
                            Layout.preferredHeight: 46
                        }
                        ColumnLayout {
                            spacing: 3
                            Layout.fillWidth: true
                            Text {
                                text: result.modelData.title; textFormat: Text.PlainText
                                font.pixelSize: 14; font.weight: Font.DemiBold; color: "#f9f6f3"
                                Layout.fillWidth: true; elide: Text.ElideRight
                            }
                            Text {
                                text: [({"series":"Dizi","live":"Canlı TV","movie":"Film"})[result.modelData.kind],
                                      result.modelData.releaseYear || "",result.modelData.categoryName].filter(Boolean).join("  ·  ")
                                textFormat: Text.PlainText; font.pixelSize: 11; color: "#b8b1b6"
                                Layout.fillWidth: true; elide: Text.ElideRight
                            }
                        }
                        MacIcon {name:"play"; color:"#b8b1b6";size:12}
                    }
                }
            }
        }
    }
}
