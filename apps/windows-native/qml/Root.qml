import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Window
import QtMultimedia

ApplicationWindow {
    id: root
    objectName: "mainWindow"
    // Leave room for the Windows frame and taskbar on smaller displays.
    width: Qt.platform.os === "windows" ? Math.max(minimumWidth, Math.min(1280, Screen.desktopAvailableWidth - 32)) : 1280
    height: Qt.platform.os === "windows" ? Math.max(minimumHeight, Math.min(800, Screen.desktopAvailableHeight - 64)) : 800
    minimumWidth: 900
    minimumHeight: 620
    visible: true
    property bool shuttingDown: false
    onClosing: {
        shuttingDown = true
        player.close()
        Qt.quit()
    }
    title: "Flixify Pro"
    color: "#100f11"
    font.family: Qt.platform.os === "windows" ? "Segoe UI" : Qt.application.font.family
    font.pixelSize: 14
    palette.window: "#100f11"
    palette.windowText: "#f9f6f3"
    palette.text: "#f9f6f3"
    palette.base: "#1c1a1d"
    palette.button: "#282529"
    palette.buttonText: "#f9f6f3"
    palette.highlight: "#ff5261"
    palette.highlightedText: "#f9f6f3"
    property string requestedSeries: ""
    property var seriesData: repository.seriesDetail
    property bool seriesPending: false
    property bool deviceLoginCompleting: repository.pairingStatus === "authorized" || repository.pairingStatus === "bootstrap_error"
    property bool accessExpired: repository.authenticated && !repository.welcomeVisible && !deviceLoginCompleting && repository.account.canPlay === false
    onSeriesDataChanged: {
        if (seriesPending && seriesData.series && String(seriesData.series.id) === requestedSeries) {
            seriesPending = false;
            seriesDialog.open();
        }
    }
    function inspect(media) {
        if (media.kind === "series") {
            requestedSeries = String(media.id);
            seriesPending = true;
            repository.showSeries(media);
            if (repository.seriesDetail.series && String(repository.seriesDetail.series.id) === requestedSeries) {
                seriesPending = false;
                seriesDialog.open();
            }
        } else
            filmDialog.show(media);
    }
    Connections {
        target: repository
        function onSourceChanged() {
            root.seriesPending = false;
            root.lastPosterKey=""
            searchSheet.close();
            seriesDialog.close();
            filmDialog.close();
        }
        function onAccessRevoked() {
            root.seriesPending = false;
            root.lastPosterKey=""
            searchSheet.close();
            seriesDialog.close();
            filmDialog.close();
        }
    }
    SoundEffect {
        id: posterSound
        source: "qrc:/brand/poster_move.wav"
        volume: 0.6
    }
    property string lastPosterKey: ""
    function posterFocused(key) {
        if (!key || root.lastPosterKey===key || !library.visible || player.active) return
        root.lastPosterKey=key
        if (repository.posterSoundEnabled) {
            posterSound.stop()
            posterSound.play()
        }
    }
    Connections {
        target: player
        function onStateChanged() {
            if (player.active && root.lastPosterKey) {
                posterSound.stop()
                root.lastPosterKey=""
            }
        }
    }
    Shortcut {
        sequence: "Ctrl+F"
        enabled: library.visible && library.enabled && !root.seriesPending && !seriesDialog.visible && !filmDialog.visible
        onActivated: searchSheet.open()
    }
    SearchSheet { id: searchSheet }
    Item {
        id: library
        anchors.fill: parent
        visible: !repository.bootstrapping && repository.authenticated && !repository.welcomeVisible && !root.accessExpired && !root.deviceLoginCompleting
        enabled: !player.active && !root.seriesPending
        onVisibleChanged: if (!visible) searchSheet.close()
        Rectangle {
            id: sidebar
            objectName: "navigationSidebar"
            readonly property bool compact: root.width < 1060
            readonly property real inset: compact ? 12 : 16
            anchors.left: parent.left
            anchors.top: parent.top
            anchors.bottom: parent.bottom
            width: compact ? 162 : 196
            color: "#151316"
            Rectangle {
                anchors.right: parent.right
                height: parent.height
                width: 1
                color: "#1fffffff"
            }
            Image {
                id: logo
                x: sidebar.inset + 7
                y: sidebar.compact ? 24 : 30
                width: sidebar.compact ? 118 : 141
                height: width * 0.27
                source: "qrc:/brand/flixify-logo.png"
                sourceSize.width: 330
                fillMode: Image.PreserveAspectFit
                Accessible.name: "Flixify Pro"
            }
            Button {
                id: quickSearch
                objectName: "sidebarSearch"
                anchors.top: logo.bottom
                anchors.topMargin: 26
                x: sidebar.inset
                width: sidebar.width - 2*x
                height: 36
                leftPadding: 12
                rightPadding: 12
                hoverEnabled: true
                Accessible.name: "Film, dizi veya kanal ara, Ctrl F"
                ToolTip.visible: hovered
                ToolTip.delay: 650
                ToolTip.text: "Film, dizi veya kanal ara (Ctrl+F)"
                onClicked: searchSheet.open()
                background: Rectangle {
                    color: quickSearch.hovered ? "#282529" : "#1c1a1d"
                    radius: 8
                    border.color: quickSearch.visualFocus ? "#f9f6f3" : "#1fffffff"
                }
                contentItem: RowLayout {
                    spacing: 9
                    MacIcon {name: "search"; size: 17}
                    Text {text: "Ara"; color: "#f9f6f3";font.pixelSize: 14;font.weight: Font.Medium;Layout.fillWidth: true}
                    Text {text: "Ctrl+F"; color: "#b8b1b6";font.pixelSize: 11;font.weight: Font.DemiBold}
                }
            }
            Column {
                id: routes
                x: sidebar.inset
                anchors.top: quickSearch.bottom
                anchors.topMargin: 22
                width: quickSearch.width
                spacing: 3
                SidebarEntry {route: "home";text: "Ana Sayfa";width: parent.width}
                SidebarEntry {route: "live";text: "Canlı TV";width: parent.width}
                SidebarEntry {route: "movies";text: "Filmler";width: parent.width}
                SidebarEntry {route: "series";text: "Diziler";width: parent.width}
            }
            Rectangle {
                id: ruleTop
                x: sidebar.inset+6
                width: quickSearch.width-12
                height: 1
                color: "#1fffffff"
                anchors.top: routes.bottom
                anchors.topMargin: 14
            }
            SidebarEntry {
                anchors.top: ruleTop.bottom
                anchors.topMargin: 14
                x: sidebar.inset
                width: quickSearch.width
                route: "favorites"
                text: "Favoriler"
            }
            Rectangle {
                x: sidebar.inset+6
                width: quickSearch.width-12
                height: 1
                color: "#1fffffff"
                anchors.bottom: accountTab.top
                anchors.bottomMargin: 10
            }
            SidebarEntry {
                id: accountTab
                anchors.bottom: parent.bottom
                anchors.bottomMargin: 16
                x: sidebar.inset
                width: quickSearch.width
                route: "account"
                text: "Hesabım"
                subtitle: repository.account.packageTitle || (repository.account.trial ? "Deneme hesabı" : "")
            }
        }
        Item {
            anchors.left: sidebar.right
            anchors.right: parent.right
            anchors.top: parent.top
            anchors.bottom: parent.bottom
            Rectangle {
                id: trial
                width: parent.width
                visible: repository.trialCountdownStatus !== "none"
                height: visible ? 34 : 0
                color: "#1c1a1d"
                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: 26
                    anchors.rightMargin: 26
                    spacing: 9
                    MacIcon {name: "clock";size: 15}
                    Text {
                        objectName: "headerTrialCountdown"
                        text: repository.trialCountdownText
                        color: "#f9f6f3"
                        font.weight: Font.DemiBold
                        font.pixelSize: 12
                        Layout.fillWidth: true
                    }
                    Button {
                        id: packages
                        Accessible.name: "Paketleri gör"
                        onClicked: repository.openWebsite("packages")
                        background: Rectangle {radius: 6; color: packages.hovered ? "#282529" : "transparent";border.color: packages.visualFocus ? "#f9f6f3" : "transparent"}
                        contentItem: RowLayout {
                            spacing: 6
                            Text {text:"Paketleri gör";color:"#f9f6f3";font.pixelSize:12;font.weight:Font.DemiBold}
                            MacIcon {name:"next";size:12}
                        }
                    }
                }
                Rectangle { width: parent.width; height: 1; color: "#1fffffff";anchors.bottom: parent.bottom }
            }
            Item {
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.top: trial.bottom
                anchors.bottom: parent.bottom
                BrowsePage {
                    id: browse
                    anchors.fill: parent
                    visible: repository.route !== "account"
                    onInspect: value => root.inspect(value)
                    onPosterFocused: key => root.posterFocused(key)
                }
                AccountPage {
                    anchors.fill: parent
                    visible: repository.route === "account"
                }
            }
        }
    }
    AccessPage {
        anchors.fill: parent
        visible: !repository.bootstrapping && (!repository.authenticated || repository.welcomeVisible || root.deviceLoginCompleting)
    }
    AccessExpired { anchors.fill: parent; visible: !repository.bootstrapping && root.accessExpired }
    Rectangle {
        anchors.fill: parent
        color: "#100f11"
        visible: repository.bootstrapping
        Column {
            anchors.centerIn: parent
            spacing: 27
            Image {
                anchors.horizontalCenter: parent.horizontalCenter
                width: 220
                height: 75
                source: "qrc:/brand/flixify-logo.png"
                fillMode: Image.PreserveAspectFit
            }
            BusyIndicator {
                anchors.horizontalCenter: parent.horizontalCenter
                running: repository.bootstrapping
                palette.dark: "#ff5261"
            }
            Text {
                text: "İçeriklerin hazırlanıyor…"
                color: "#b8b1b6"
                font.pixelSize: 14
            }
        }
    }
    Rectangle {
        anchors.fill: parent
        color: "#80000000"
        visible: root.seriesPending
        MouseArea {
            anchors.fill: parent
        }
        Rectangle {
            width: 250
            height: 142
            anchors.centerIn: parent
            radius: 16
            color: "#1c1a1d"
            Column {
                anchors.centerIn: parent
                spacing: 12
                BusyIndicator {
                    anchors.horizontalCenter: parent.horizontalCenter
                    running: root.seriesPending
                }
                Text {
                    text: "Bölümler yükleniyor…"
                    color: "#f9f6f3"
                    font.pixelSize: 14
                }
            }
        }
    }
    Connections {
        target: repository
        function onStateChanged() {
            if (root.seriesPending && repository.error && !repository.busy)
                root.seriesPending = false;
        }
    }
    SeriesDialog {
        id: seriesDialog
    }
    DetailDialog {
        id: filmDialog
    }
    PlayerWindow {
        owner: root
        onSeriesRequested: value => root.inspect(value)
    }
}
