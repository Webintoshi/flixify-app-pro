pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

DetailSheet {
    id: detail
    objectName: "filmPopup"
    width: Math.min(720, parent.width - 60)
    height: Math.min(live ? 515 : 406, parent.height - 60)
    sectionName: live ? "Canlı TV" : media.kind === "episode" ? "Bölüm" : "Film"
    sectionIcon: live ? "live" : "movie"
    information: {
        const values = [];
        if (media.kind === "episode")
            values.push(media.season + ". sezon · " + media.episode + ". bölüm");
        if (media.releaseYear > 0)
            values.push(String(media.releaseYear));
        return values.join("  ·  ");
    }

    function show(value) {
        media = value;
        if (live) {
            currentTime = Date.now();
            repository.loadEpg(value);
        }
        open();
    }
    onClosed: media = ({})

    property double currentTime: Date.now()
    Timer {
        interval: 30000
        repeat: true
        running: detail.visible && detail.live
        onTriggered: detail.currentTime = Date.now()
    }

    sectionHeader: live ? programmeHeader : null
    Component {
        id: programmeHeader
        ColumnLayout {
            spacing: 18
            Text {
                text: "Yayın akışı"
                color: "#f9f6f3"
                font.pixelSize: 18
                font.weight: Font.DemiBold
                Accessible.role: Accessible.Heading
            }
            RowLayout {
                Layout.fillWidth: true
                visible: repository.programmes.length === 0
                spacing: 12
                BusyIndicator {
                    running: repository.programmeStatus === "loading"
                    visible: running
                    Layout.preferredWidth: 20
                    Layout.preferredHeight: 20
                }
                Text {
                    Layout.fillWidth: true
                    text: repository.programmeStatus === "loading" ? "Yayın akışı yükleniyor…"
                        : repository.programmeStatus === "failed" ? "Kanalın yayın akışı şu anda yüklenemedi."
                        : "Bu kanal için yayın akışı bilgisi bulunmuyor."
                    color: "#b8b1b6"
                    wrapMode: Text.Wrap
                    font.pixelSize: 13
                }
                ActionButton {
                    objectName: "detailRetrySchedule"
                    visible: repository.programmeStatus === "failed"
                    text: "Tekrar dene"
                    onClicked: repository.loadEpg(detail.media)
                }
            }
        }
    }

    rows: live && visible ? repository.programmes : []
    rowSpacing: 2
    rowDelegate: Rectangle {
        id: programme
        required property var modelData
        readonly property bool current: modelData.startsAt <= detail.currentTime && modelData.endsAt > detail.currentTime
        readonly property date start: new Date(modelData.startsAt)
        readonly property bool today: start.toDateString() === new Date(detail.currentTime).toDateString()
        width: ListView.view.width
        height: line.implicitHeight + 20
        color: current ? "#12f9f6f3" : "transparent"
        radius: 6
        RowLayout {
            id: line
            anchors.fill: parent
            anchors.margins: 10
            spacing: 14
            ColumnLayout {
                Layout.preferredWidth: 62
                Layout.alignment: Qt.AlignTop
                spacing: 3
                Text {
                    text: programme.start.toLocaleTimeString(Qt.locale("tr_TR"), "HH:mm")
                    color: programme.current ? "#f9f6f3" : "#b8b1b6"
                    font.pixelSize: 13
                    font.weight: Font.DemiBold
                }
                Text {
                    visible: !programme.today
                    text: programme.start.toLocaleDateString(Qt.locale("tr_TR"), "d MMM")
                    color: programme.current ? "#f9f6f3" : "#b8b1b6"
                    font.pixelSize: 11
                }
            }
            Text {
                Layout.fillWidth: true
                Layout.alignment: Qt.AlignTop
                text: programme.modelData.title
                textFormat: Text.PlainText
                color: "#f9f6f3"
                font.pixelSize: 13
                font.weight: programme.current ? Font.DemiBold : Font.Normal
                wrapMode: Text.Wrap
            }
            RowLayout {
                visible: programme.current
                spacing: 5
                MacIcon { name: "live"; size: 14; color: "#ff5261" }
                Text {
                    text: "Yayında"
                    color: "#ff5261"
                    font.pixelSize: 12
                    font.weight: Font.DemiBold
                }
            }
        }
    }
}
