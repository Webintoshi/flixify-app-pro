import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Popup {
    id: panel
    popupType: Popup.Item
    width: 352
    height: 340
    padding: 18
    focus: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
    background: Rectangle { radius: 12; color: "#1C1A1D"; border.color: "#1FFFFFFF" }

    // Only materialize the requested season while the popover is on screen.
    // The player's stateChanged signal also runs on every position update.
    readonly property string seriesID: String(player.item.seriesID || "")
    readonly property string episodeID: String(player.item.id || "")
    readonly property var seasons: {
        if (!visible || !seriesID) return []
        const detail = repository.seriesDetail
        return detail.series && String(detail.series.id) === seriesID ? detail.seasons || [] : []
    }
    property int selectedSeason: 0
    readonly property int seasonIndex: Math.max(0, seasons.findIndex(season => season.number === selectedSeason))
    readonly property var rows: seasons.length ? seasons[seasonIndex].episodes : []
    function selectEpisode(index) {
        const target = rows[index]
        if (!target) return
        player.cancelNext()
        close()
        repository.playItem(target)
    }
    function showCurrent() {
        if (!visible || !rows.length) return
        seasonPicker.currentIndex = seasonIndex
        episodeList.currentIndex = Math.max(0, rows.findIndex(episode => String(episode.id) === episodeID))
        episodeList.positionViewAtIndex(episodeList.currentIndex, ListView.Center)
    }
    onAboutToShow: selectedSeason = player.item.season || 0
    onOpened: showCurrent()
    onRowsChanged: if (visible) Qt.callLater(showCurrent)
    onClosed: seasonPicker.popup.close()
    contentItem: ColumnLayout {
        spacing: 12
        RowLayout {
            Layout.fillWidth: true
            Text {
                text: "Bölümler"
                color: "#F9F6F3"
                font.family: "Segoe UI"
                font.pixelSize: 16
                font.weight: Font.DemiBold
                Layout.fillWidth: true
            }
            ComboBox {
                id: seasonPicker
                objectName: "playerSeasonPicker"
                Accessible.name: "Sezon seç"
                visible: count > 0
                enabled: count > 1
                model: panel.seasons
                textRole: "number"
                displayText: panel.seasons.length ? panel.seasons[panel.seasonIndex].number + ". sezon" : ""
                onActivated: index => panel.selectedSeason = panel.seasons[index].number
                implicitWidth: 114
                implicitHeight: 30
                leftPadding: 10
                rightPadding: 25
                contentItem: Text {
                    text: seasonPicker.displayText
                    color: "#F9F6F3"
                    font.family: "Segoe UI"
                    font.pixelSize: 13
                    verticalAlignment: Text.AlignVCenter
                }
                background: Rectangle {
                    radius: 6
                    color: seasonPicker.hovered ? "#373338" : "#282529"
                    border.color: seasonPicker.visualFocus ? "#F9F6F3" : "#1FFFFFFF"
                }
                indicator: PlayerIcon {
                    name: "chevronDown"
                    width: 15
                    height: 15
                    anchors.right: parent.right
                    anchors.rightMargin: 7
                    anchors.verticalCenter: parent.verticalCenter
                }
                popup: Popup {
                    popupType: Popup.Item
                    y: seasonPicker.height + 4
                    width: seasonPicker.width
                    padding: 4
                    implicitHeight: Math.min(seasonList.contentHeight + 8, 232)
                    background: Rectangle { radius: 8; color: "#282529"; border.color: "#1FFFFFFF" }
                    contentItem: ListView {
                        id: seasonList
                        clip: true
                        model: seasonPicker.popup.visible ? seasonPicker.delegateModel : null
                        currentIndex: seasonPicker.highlightedIndex
                        ScrollIndicator.vertical: ScrollIndicator {}
                    }
                }
                delegate: ItemDelegate {
                    id: seasonChoice
                    required property int index
                    required property var modelData
                    width: seasonPicker.width - 8
                    height: 30
                    highlighted: seasonPicker.highlightedIndex === index
                    text: modelData.number + ". sezon"
                    contentItem: Text {
                        text: seasonChoice.text
                        color: "#F9F6F3"
                        font.family: "Segoe UI"
                        font.pixelSize: 13
                        verticalAlignment: Text.AlignVCenter
                    }
                    background: Rectangle {
                        radius: 4
                        color: seasonChoice.highlighted || seasonChoice.hovered ? "#BD263C" : "transparent"
                    }
                }
            }
        }
        Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#1FFFFFFF" }
        Text {
            visible: !panel.rows.length
            text: repository.busy ? "Bölümler yükleniyor…" : repository.error || "Kullanılabilir bölüm bulunamadı."
            textFormat: Text.PlainText
            wrapMode: Text.WordWrap
            color: "#B8B1B6"
            font.family: "Segoe UI"
            font.pixelSize: 13
            Layout.fillHeight: true
            Layout.fillWidth: true
        }
        ListView {
            id: episodeList
            objectName: "playerSeasonEpisodes"
            visible: panel.rows.length > 0
            model: panel.rows
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            spacing: 3
            boundsBehavior: Flickable.StopAtBounds
            activeFocusOnTab: true
            keyNavigationEnabled: true
            ScrollIndicator.vertical: ScrollIndicator {}
            Keys.onReturnPressed: panel.selectEpisode(currentIndex)
            Keys.onEnterPressed: panel.selectEpisode(currentIndex)
            Keys.onSpacePressed: panel.selectEpisode(currentIndex)
            delegate: Button {
                id: episode
                required property var modelData
                required property int index
                readonly property bool current: String(modelData.id) === panel.episodeID
                width: ListView.view.width
                height: 54
                padding: 7
                hoverEnabled: true
                focusPolicy: Qt.NoFocus
                Accessible.name: modelData.season + ". sezon, " + modelData.episode + ". bölüm, " + modelData.title
                Accessible.selected: current
                onClicked: panel.selectEpisode(index)
                background: Rectangle {
                    radius: 8
                    color: episode.current || episode.hovered ? "#17F9F6F3" : "#06F9F6F3"
                    border.width: episodeList.activeFocus && episode.ListView.isCurrentItem ? 1 : 0
                    border.color: "#F9F6F3"
                }
                contentItem: RowLayout {
                    spacing: 10
                    Artwork {
                        visible: !!episode.modelData.artworkURL
                        Layout.preferredWidth: 62
                        Layout.preferredHeight: 40
                        source: episode.modelData.artworkURL || ""
                        radius: 5
                        cornerColor: episode.current || episode.hovered ? "#302E30" : "#211F22"
                    }
                    ColumnLayout {
                        spacing: 3
                        Layout.fillWidth: true
                        Text {
                            text: episode.modelData.episode + ". bölüm"
                            color: "#B8B1B6"
                            font.family: "Segoe UI"
                            font.pixelSize: 11
                            font.weight: Font.Medium
                        }
                        Text {
                            text: episode.modelData.title
                            textFormat: Text.PlainText
                            color: "#F9F6F3"
                            font.family: "Segoe UI"
                            font.pixelSize: 13
                            font.weight: Font.DemiBold
                            Layout.fillWidth: true
                            elide: Text.ElideRight
                        }
                    }
                    Rectangle {
                        implicitWidth: 23
                        implicitHeight: 23
                        radius: 12
                        color: "#12F9F6F3"
                        PlayerIcon {
                            anchors.centerIn: parent
                            width: 14
                            height: 14
                            name: episode.current ? "audio" : "play"
                            ink: episode.current ? "#FF5261" : "#F9F6F3"
                        }
                    }
                }
                HoverHandler { cursorShape: Qt.PointingHandCursor }
            }
        }
    }
}
