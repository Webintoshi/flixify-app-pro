pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

// One scroll surface keeps long synopses readable without instantiating every episode.
Popup {
    id: sheet
    property var media: ({})
    property string sectionName
    property string sectionIcon
    property string information
    property bool playable: true
    property Component sectionHeader
    property alias rows: results.model
    property alias rowDelegate: results.delegate
    property alias rowSpacing: results.spacing
    readonly property bool live: media.kind === "live"
    readonly property bool favorite: {
        repository.libraryRevision;
        return !!media.id && repository.isFavorite(media);
    }
    readonly property string metadata: [information, media.categoryName].filter(value => !!value).join("  ·  ")
    readonly property real rating: Number(media.rating) > 0 && Number(media.rating) <= 10 ? Number(media.rating) : 0

    parent: Overlay.overlay
    anchors.centerIn: parent
    modal: true
    dim: true
    focus: true
    padding: 0
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
    Overlay.modal: Rectangle { color: "#80000000" }
    background: Rectangle {
        color: "#100F11"
        radius: 16
        border.color: "#1fffffff"
    }
    onOpened: {
        results.positionViewAtBeginning();
        closeButton.forceActiveFocus(Qt.PopupFocusReason);
    }

    function play(value) {
        if (!value || !value.id) return;
        repository.playItem(value);
        close();
    }

    contentItem: ColumnLayout {
        spacing: 0
        RowLayout {
            Layout.fillWidth: true
            Layout.preferredHeight: 54
            Layout.leftMargin: 26
            Layout.rightMargin: 26
            spacing: 7
            MacIcon { name: sheet.sectionIcon; size: 16; color: "#b8b1b6" }
            Text {
                Layout.fillWidth: true
                text: sheet.sectionName
                font.pixelSize: 13
                font.weight: Font.DemiBold
                color: "#b8b1b6"
            }
            Button {
                id: closeButton
                objectName: "detailClose"
                Layout.preferredWidth: 30
                Layout.preferredHeight: 30
                hoverEnabled: true
                padding: 8
                focusPolicy: Qt.StrongFocus
                Accessible.name: "Kapat"
                ToolTip.text: "Kapat (Esc)"
                ToolTip.visible: hovered
                ToolTip.delay: 500
                contentItem: MacIcon { name: "close"; size: 14; color: "#f9f6f3" }
                background: Rectangle {
                    radius: 15
                    color: closeButton.hovered ? "#31f9f6f3" : "#14f9f6f3"
                    border.color: closeButton.visualFocus ? "#f9f6f3" : "transparent"
                }
                onClicked: sheet.close()
            }
        }
        Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#1fffffff" }
        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.bottomMargin: 3
            ListView {
                id: results
                anchors.fill: parent
                anchors.leftMargin: 26
                anchors.rightMargin: 26
                clip: true
                reuseItems: true
                boundsBehavior: Flickable.StopAtBounds
                keyNavigationEnabled: true
                currentIndex: -1
                ScrollBar.vertical: ScrollBar {
                    parent: results.parent
                    x: results.x + results.width + 8
                    y: results.y
                    height: results.height
                }
                header: ColumnLayout {
                    width: results.width
                    spacing: 20
                    RowLayout {
                        Layout.topMargin: 26
                        Layout.fillWidth: true
                        spacing: 28
                        ColumnLayout {
                            Layout.fillWidth: true
                            Layout.preferredWidth: 0
                            Layout.alignment: Qt.AlignTop
                            spacing: 13
                            Text {
                                Layout.fillWidth: true
                                visible: !!text
                                text: sheet.metadata
                                textFormat: Text.PlainText
                                color: "#b8b1b6"
                                font.pixelSize: 13
                                font.weight: Font.Medium
                                wrapMode: Text.Wrap
                            }
                            Text {
                                Layout.fillWidth: true
                                text: sheet.media.title || ""
                                textFormat: Text.PlainText
                                color: "#f9f6f3"
                                font.pixelSize: 35
                                font.weight: Font.Bold
                                font.letterSpacing: -0.8
                                wrapMode: Text.Wrap
                                Accessible.role: Accessible.Heading
                            }
                            RowLayout {
                                spacing: 5
                                visible: sheet.rating > 0
                                MacIcon { name: "star"; size: 14; color: "#f9f6f3" }
                                Text {
                                    text: (sheet.media.ratingIsIMDb ? "IMDb " : "Sağlayıcı puanı ")
                                        + sheet.rating.toLocaleString(Qt.locale("tr_TR"), "f", Number.isInteger(sheet.rating) ? 0 : 1) + "/10"
                                    font.pixelSize: 13
                                    font.weight: Font.DemiBold
                                    color: "#f9f6f3"
                                }
                            }
                            Text {
                                Layout.fillWidth: true
                                visible: !!text
                                text: sheet.media.description || ""
                                textFormat: Text.PlainText
                                color: "#b8b1b6"
                                font.pixelSize: 14
                                lineHeight: 1.18
                                wrapMode: Text.Wrap
                            }
                            RowLayout {
                                Layout.topMargin: 4
                                spacing: 8
                                ActionButton {
                                    objectName: "detailPlay"
                                    text: sheet.live ? "Canlı izle" : "İzle"
                                    prominent: true
                                    symbol: "▶"
                                    enabled: !!sheet.media.id && sheet.playable
                                    onClicked: sheet.play(sheet.media)
                                }
                                ActionButton {
                                    objectName: "detailFavorite"
                                    text: sheet.favorite ? "Listemde" : "Listeme ekle"
                                    symbol: sheet.favorite ? "✓" : "＋"
                                    accessibleLabel: sheet.favorite ? "Listemden çıkar" : "Listeme ekle"
                                    enabled: !!sheet.media.id
                                    onClicked: repository.toggleFavorite(sheet.media)
                                }
                            }
                            Text {
                                Layout.fillWidth: true
                                visible: !!text
                                text: repository.error
                                textFormat: Text.PlainText
                                color: "#f9f6f3"
                                font.pixelSize: 13
                                wrapMode: Text.Wrap
                            }
                        }
                        Artwork {
                            Layout.alignment: Qt.AlignTop
                            Layout.preferredWidth: sheet.live ? 168 : 148
                            Layout.preferredHeight: sheet.live ? 100 : 212
                            source: sheet.visible ? sheet.media.artworkURL || "" : ""
                            landscape: sheet.live
                            title: sheet.media.title || ""
                            radius: 8
                            Rectangle {
                                anchors.fill: parent
                                color: "transparent"
                                border.color: "#1af9f6f3"
                                radius: 8
                            }
                        }
                    }
                    Rectangle {
                        visible: !!sheet.sectionHeader
                        Layout.fillWidth: true
                        implicitHeight: 1
                        color: "#1fffffff"
                    }
                    Loader {
                        Layout.fillWidth: true
                        Layout.bottomMargin: 20
                        visible: active
                        active: !!sheet.sectionHeader
                        sourceComponent: sheet.sectionHeader
                    }
                }
                footer: Item { height: 26; width: results.width }
            }
        }
    }
}
