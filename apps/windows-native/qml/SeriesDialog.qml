pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

DetailSheet {
    id: detail
    objectName: "seriesPopup"
    width: Math.min(760, parent.width - 60)
    height: Math.min(540, parent.height - 60)
    readonly property var series: repository.seriesDetail.series || ({})
    readonly property var seasons: repository.seriesDetail.seasons || []
    readonly property int totalEpisodes: seasons.reduce((total, season) => total + season.episodes.length, 0)
    property int seasonIndex: 0
    onAboutToShow: seasonIndex = 0

    media: series
    sectionName: "Dizi"
    sectionIcon: "series"
    information: seasons.length + " sezon  ·  " + totalEpisodes + " bölüm"
    playable: totalEpisodes > 0
    sectionHeader: ColumnLayout {
        spacing: 16
        RowLayout {
            Layout.fillWidth: true
            spacing: 14
            Text {
                Layout.fillWidth: true
                text: "Bölümler"
                color: "#f9f6f3"
                font.pixelSize: 18
                font.weight: Font.DemiBold
                Accessible.role: Accessible.Heading
            }
            SelectBox {
                objectName: "seriesSeason"
                visible: detail.seasons.length > 0
                Layout.preferredWidth: Math.max(106, contentItem.implicitWidth + 46)
                Layout.preferredHeight: 32
                model: detail.seasons.map(season => season.number + ". sezon")
                currentIndex: detail.seasonIndex
                Accessible.name: "Sezon seç"
                onActivated: index => detail.seasonIndex = index
            }
        }
        Text {
            visible: !detail.rows.length
            text: repository.busy ? "Bölümler yükleniyor…" : "Bu sezon için bölüm bulunamadı."
            color: "#b8b1b6"
            font.pixelSize: 14
        }
    }
    rows: visible && seasons[seasonIndex] ? seasons[seasonIndex].episodes : []
    rowSpacing: 3
    rowDelegate: Button {
        id: episode
        required property var modelData
        readonly property bool watched: {
            repository.libraryRevision;
            return repository.isWatched(modelData);
        }
        objectName: "episode-" + modelData.season + "-" + modelData.episode
        width: ListView.view.width
        height: 70
        padding: 9
        hoverEnabled: true
        focusPolicy: Qt.StrongFocus
        Accessible.name: modelData.season + ". sezon, " + modelData.episode + ". bölüm, "
            + modelData.title + (watched ? ", izlendi" : "")
        onClicked: detail.play(modelData)
        onActiveFocusChanged: if (activeFocus) ListView.view.currentIndex = index
        required property int index
        Keys.onReturnPressed: click()
        Keys.onEnterPressed: click()
        background: Rectangle {
            radius: 8
            color: episode.down ? "#24f9f6f3" : episode.hovered || episode.visualFocus ? "#17f9f6f3" : "#06f9f6f3"
            border.color: episode.visualFocus ? "#f9f6f3" : "transparent"
        }
        contentItem: RowLayout {
            spacing: 15
            Artwork {
                visible: !!episode.modelData.artworkURL
                source: episode.modelData.artworkURL || ""
                Layout.preferredWidth: 86
                Layout.preferredHeight: 52
                radius: 5
            }
            ColumnLayout {
                Layout.fillWidth: true
                Layout.preferredWidth: 0
                spacing: 4
                Text {
                    text: episode.modelData.episode + ". bölüm"
                    color: "#b8b1b6"
                    font.pixelSize: 12
                    font.weight: Font.Medium
                }
                Text {
                    Layout.fillWidth: true
                    text: episode.modelData.title
                    textFormat: Text.PlainText
                    color: "#f9f6f3"
                    font.pixelSize: 15
                    font.weight: Font.DemiBold
                    maximumLineCount: 2
                    wrapMode: Text.Wrap
                    elide: Text.ElideRight
                }
            }
            Rectangle {
                visible: episode.watched
                implicitWidth: 17
                implicitHeight: 17
                color: "transparent"
                border.color: "#b8b1b6"
                radius: 9
                MacIcon {
                    anchors.centerIn: parent
                    name: "check"
                    color: "#b8b1b6"
                    size: 11
                }
            }
            Rectangle {
                implicitWidth: 30
                implicitHeight: 30
                radius: 15
                color: "#12f9f6f3"
                MacIcon {
                    anchors.centerIn: parent
                    name: "play"
                    color: "#f9f6f3"
                    size: 13
                }
            }
        }
    }
}
