import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Window
import Flixify.Native 1.0

Window {
    id: videoWindow
    objectName: "playerWindow"
    property var owner
    signal seriesRequested(var media)
    transientParent: owner
    title: player.title ? player.title + " · Flixify Pro" : "Flixify Pro"
    width: owner ? owner.width : 1280
    height: owner ? owner.height : 800
    minimumWidth: 900
    minimumHeight: 620
    x: owner ? owner.x : 100
    y: owner ? owner.y : 100
    color: "black"
    property bool playbackActive: player.active
    property bool playbackFullScreen: player.fullScreen
    property bool ownsActiveWindow: desktopFocusedWindow === videoWindow || desktopFocusedWindow === controlsWindow
    property point lastPointerPosition: Qt.point(-100000, -100000)
    property string programmeItemID: ""
    property double guideTime: Date.now()
    readonly property var currentProgramme: player.live ? repository.programmes.find(programme =>
        programme.startsAt <= guideTime && programme.endsAt > guideTime) || ({}) : ({})
    Timer {
        interval: 30000
        repeat: true
        running: player.active && player.live
        triggeredOnStart: true
        onTriggered: videoWindow.guideTime = Date.now()
    }
    property int lastVolume: 85
    function adjustVolume(value) {
        const volume = Math.max(0, Math.min(100, Math.round(value)))
        if (volume > 0) lastVolume = volume
        player.setVolume(volume)
        if (volume > 0 && player.muted) player.setMuted(false)
        controlsWindow.dismissed = false
    }
    function togglePlayback() {
        controlsWindow.dismissed = false
        if (player.nextCountdown > 0) player.cancelNext()
        player.togglePause()
    }
    function seekBy(seconds) {
        controlsWindow.dismissed = false
        if (player.nextCountdown > 0) player.cancelNext()
        player.seekBy(seconds)
    }
    function changeChannel(offset) {
        controlsWindow.dismissed = false
        player.interact()
        player.switchChannel(offset)
    }
    function handleEscape() {
        if (controlsWindow.menuOpen) return
        if (player.nextCountdown > 0) player.cancelNext()
        else if (player.playing && controlsWindow.chromeVisible)
            controlsWindow.dismissed = true
        else if (player.fullScreen) player.setFullScreen(false)
        else player.close()
    }
    function pointerMoved(x, y) {
        if (Math.abs(x - lastPointerPosition.x) < 0.5 && Math.abs(y - lastPointerPosition.y) < 0.5) return
        lastPointerPosition = Qt.point(x, y)
        controlsWindow.dismissed = false
        player.interact()
    }
    onPlaybackActiveChanged: {
        if (!playbackActive) {
            pointerClick.stop()
            controlsWindow.dismissed = false
            controlsWindow.dismissPanels()
            programmeItemID = ""
        }
        Qt.callLater(synchronizeVisibility)
    }
    onPlaybackFullScreenChanged: {
        controlsWindow.dismissed = false
        Qt.callLater(synchronizeVisibility)
    }
    Component.onCompleted: synchronizeVisibility()
    function synchronizeVisibility() {
        if (!playbackActive) hide()
        else if (playbackFullScreen) showFullScreen()
        else showNormal()
    }
    Connections {
        target: player
        function onStateChanged() {
            if (player.active && player.live && programmeItemID !== String(player.item.id)) {
                programmeItemID = String(player.item.id)
                repository.loadEpg(player.item)
            }
        }
    }
    onClosing: function(close) {
        close.accepted = owner && owner.shuttingDown
        player.close()
    }
    onVisibleChanged: if (visible) requestActivate()
    function clock(milliseconds) {
        const seconds = Math.max(0, Math.floor(milliseconds / 1000))
        return (seconds >= 3600 ? Math.floor(seconds / 3600) + ":" : "") + (seconds >= 3600 ? String(Math.floor(seconds / 60) % 60).padStart(2, "0") : Math.floor(seconds / 60)) + ":" + String(seconds % 60).padStart(2, "0")
    }
    function trackName(track, index) {
        return typeof track === "string" ? track : track.title || track.name || track.label || "Parça " + (index + 1)
    }
    function trackID(track, index) {
        return typeof track === "object" && track.id !== undefined ? track.id : index
    }
    NativeVideoSurface {
        id: surface
        objectName: "nativeVideoSurface"
        playbackController: player
        anchors.fill: parent
        mousePassthrough: false
        focus: true
        Keys.onEscapePressed: videoWindow.handleEscape()
        onSurfaceHandleChanged: player.setSurface(surfaceHandle)
        onPointerActivity: function(globalPosition) { videoWindow.pointerMoved(globalPosition.x, globalPosition.y) }
    }
    Shortcut {
        sequence: "Space"
        enabled: player.active && videoWindow.ownsActiveWindow && !controlsWindow.menuOpen && !controlsWindow.controlFocused
        context: Qt.ApplicationShortcut
        onActivated: videoWindow.togglePlayback()
    }
    Shortcut {
        sequence: "Left"
        enabled: player.active && videoWindow.ownsActiveWindow && !player.live && !controlsWindow.menuOpen && !controlsWindow.controlFocused
        context: Qt.ApplicationShortcut
        onActivated: videoWindow.seekBy(-10)
    }
    Shortcut {
        sequence: "Right"
        enabled: player.active && videoWindow.ownsActiveWindow && !player.live && !controlsWindow.menuOpen && !controlsWindow.controlFocused
        context: Qt.ApplicationShortcut
        onActivated: videoWindow.seekBy(10)
    }
    Shortcut {
        sequences: ["F", "F11"]
        enabled: player.active && videoWindow.ownsActiveWindow && !controlsWindow.menuOpen
        context: Qt.ApplicationShortcut
        onActivated: { player.setFullScreen(!player.fullScreen); player.interact() }
    }
    Shortcut {
        sequence: "Up"
        enabled: player.active && videoWindow.ownsActiveWindow && !controlsWindow.menuOpen && !controlsWindow.controlFocused
        context: Qt.ApplicationShortcut
        onActivated: player.live ? videoWindow.changeChannel(-1) : videoWindow.adjustVolume(player.volume + 5)
    }
    Shortcut {
        sequence: "Down"
        enabled: player.active && videoWindow.ownsActiveWindow && !controlsWindow.menuOpen && !controlsWindow.controlFocused
        context: Qt.ApplicationShortcut
        onActivated: player.live ? videoWindow.changeChannel(1) : videoWindow.adjustVolume(player.volume - 5)
    }
    Window {
        id: controlsWindow
        objectName: "playerOverlay"
        transientParent: videoWindow
        flags: Qt.Tool | Qt.FramelessWindowHint | Qt.NoDropShadowWindowHint
        // Zero-alpha Win32 pixels pass clicks through to VLC instead of the controls.
        color: "#01000000"
        x: videoWindow.x
        y: videoWindow.y
        width: videoWindow.width
        height: videoWindow.height
        visible: videoWindow.visible && videoWindow.visibility !== Window.Minimized
        onVisibleChanged: if (visible) requestActivate()
        onClosing: function(close) {
            close.accepted = videoWindow.owner && videoWindow.owner.shuttingDown
            player.close()
        }
        property bool menuOpen: audioMenu.visible || subtitleMenu.visible || episodeMenu.visible || settingsPanel.visible || guidePanel.visible
        property bool dismissed: false
        readonly property bool keyboardFocus: controlFocused && !!activeFocusItem && activeFocusItem.visualFocus === true
        property bool chromeVisible: menuOpen || player.nextCountdown > 0 || !!player.error
            || (!dismissed && (player.controlsVisible || keyboardFocus))
        property bool controlFocused: isControlFocus(activeFocusItem)
        function isControlFocus(item) {
            while (item && item !== contentItem) {
                if (item.handlesPlaybackKeys === true || item === timeline || item === volumeSlider) return true
                item = item.parent
            }
            return false
        }
        function dismissPanels() {
            audioMenu.close(); subtitleMenu.close(); episodeMenu.close(); settingsPanel.close(); guidePanel.close()
        }
        function panelTriggerPosition(button) {
            let x = 0, y = 0, item = button
            while (item && item !== contentItem) {
                x += item.x
                y += item.y
                item = item.parent
            }
            return Qt.point(x, y)
        }
        function openPanel(panel, button) {
            panel.x = Qt.binding(function() {
                const point = controlsWindow.panelTriggerPosition(button)
                return Math.max(12, Math.min(controlsWindow.width - panel.width - 12, point.x))
            })
            panel.y = Qt.binding(function() {
                const point = controlsWindow.panelTriggerPosition(button)
                const topEdge = timeline.visible ? controlsWindow.panelTriggerPosition(timeline).y : point.y
                return Math.max(12, Math.min(controlsWindow.height - panel.height - 12, topEdge - panel.height - 10))
            })
            panel.open()
            player.interact()
        }
        property bool held: menuOpen || timeline.pressed || volumeSlider.pressed
        onHeldChanged: player.holdControls(held)
        onActiveFocusItemChanged: if (active && player.controlsVisible && controlFocused) player.interact()
        Item {
            anchors.fill: parent
            focus: true
            Keys.onEscapePressed: videoWindow.handleEscape()
            Keys.onPressed: function(event) {
                if (event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab) {
                    controlsWindow.dismissed = false
                    player.interact()
                    event.accepted = false
                }
            }
            HoverHandler {
                id: hover
                objectName: "videoHover"
                onPointChanged: if (hovered) {
                    const globalPosition = parent.mapToGlobal(point.scenePosition.x, point.scenePosition.y)
                    videoWindow.pointerMoved(globalPosition.x, globalPosition.y)
                }
            }
            MouseArea {
                objectName: "videoPointerArea"
                anchors.fill: parent
                hoverEnabled: true
                onPositionChanged: function(event) {
                    if (containsMouse) {
                        const globalPosition = mapToGlobal(event.x, event.y)
                        videoWindow.pointerMoved(globalPosition.x, globalPosition.y)
                    }
                }
                onClicked: { controlsWindow.dismissed = false; player.interact(); pointerClick.restart() }
                onDoubleClicked: { pointerClick.stop(); player.setFullScreen(!player.fullScreen) }
            }
            Timer { id: pointerClick; objectName: "videoSingleClickTimer"; interval: Qt.styleHints.mouseDoubleClickInterval; onTriggered: if (player.active) videoWindow.togglePlayback() }
            Item {
                id: header
                anchors.top: parent.top
                width: parent.width
                height: heading.implicitHeight + 48
                // Keep the first input after idle actionable, even before the next frame.
                visible: controlsWindow.chromeVisible || opacity > 0
                enabled: controlsWindow.chromeVisible
                opacity: controlsWindow.chromeVisible ? 1 : 0
                Behavior on opacity {
                    enabled: !controlsWindow.chromeVisible
                    NumberAnimation { duration: 160; easing.type: Easing.OutQuad }
                }
                Rectangle {
                    anchors.fill: parent
                    gradient: Gradient {
                        GradientStop { position: 0; color: "#D1000000" }
                        GradientStop { position: 1; color: "transparent" }
                    }
                }
                RowLayout {
                    id: heading
                    anchors.top: parent.top
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.topMargin: 20
                    anchors.leftMargin: 26
                    anchors.rightMargin: 26
                    spacing: 14
                    PlayerToolButton {
                        objectName: "playerCloseAction"
                        iconName: "previousChannel"
                        accessibleLabel: "Oynatıcıyı kapat"
                        onHoveredChanged: if (hovered) player.interact()
                        onClicked: player.close()
                    }
                    ColumnLayout {
                        spacing: 4
                        Layout.fillWidth: true
                        Layout.minimumWidth: 0
                        Text {
                            objectName: "playerTitle"
                            text: player.title
                            textFormat: Text.PlainText
                            color: "white"
                            font.family: "Segoe UI"
                            font.pixelSize: 22
                            font.weight: Font.DemiBold
                            font.letterSpacing: -0.4
                            wrapMode: Text.Wrap
                            maximumLineCount: 2
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                        }
                        RowLayout {
                            objectName: "playerLiveBadge"
                            visible: player.live
                            spacing: 6
                            Layout.fillWidth: true
                            Rectangle { implicitWidth: 6; implicitHeight: 6; radius: 3; color: "#FF5261" }
                            Text {
                                text: "Canlı"
                                font.family: "Segoe UI"
                                font.pixelSize: 13
                                color: "#D1FFFFFF"
                            }
                            Text {
                                text: videoWindow.currentProgramme.title ? "·  " + videoWindow.currentProgramme.title : ""
                                textFormat: Text.PlainText
                                color: "#D1FFFFFF"
                                font.family: "Segoe UI"
                                font.pixelSize: 13
                                Layout.fillWidth: true
                                elide: Text.ElideRight
                            }
                        }
                        Text {
                            visible: player.item.kind === "episode"
                            text: player.item.season + ". sezon · " + player.item.episode + ". bölüm"
                            color: "#BFFFFFFF"
                            font.family: "Segoe UI"
                            font.pixelSize: 13
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                        }
                    }
                    PlayerToolButton {
                        objectName: "playerFavoriteAction"
                        property bool favorite: { repository.libraryRevision; return !!player.item.id && repository.isFavorite(player.item) }
                        iconName: favorite ? "heartFilled" : "heart"
                        iconColor: favorite ? "#FF5261" : "white"
                        accessibleLabel: favorite ? "Listemden çıkar" : "Listeme ekle"
                        onHoveredChanged: if (hovered) player.interact()
                        onClicked: { repository.toggleFavorite(player.item); player.interact() }
                    }
                }
            }
            Column {
                anchors.centerIn: parent
                spacing: 14
                visible: player.loading || !!player.error
                BusyIndicator {
                    anchors.horizontalCenter: parent.horizontalCenter
                    running: player.loading && !player.error
                    visible: running
                    palette.dark: "white"
                    Accessible.name: "Yayın açılıyor"
                }
                PlayerIcon {
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: 34
                    height: 34
                    name: "playBlocked"
                    ink: "#B8B1B6"
                    visible: !!player.error
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    visible: !!player.error
                    text: "Oynatma durdu"
                    color: "#F9F6F3"
                    font.family: "Segoe UI"
                    font.pixelSize: 19
                    font.weight: Font.DemiBold
                }
                Text {
                    text: player.error
                    textFormat: Text.PlainText
                    visible: !!player.error
                    color: "#B8B1B6"
                    font.family: "Segoe UI"
                    font.pixelSize: 14
                    wrapMode: Text.WordWrap
                    width: Math.min(410, controlsWindow.width - 80)
                    horizontalAlignment: Text.AlignHCenter
                }
                Row {
                    anchors.horizontalCenter: parent.horizontalCenter
                    spacing: 9
                    visible: !!player.error
                    ActionButton { text: "Tekrar dene"; prominent: true; onClicked: repository.refreshPlayback(player.item) }
                    ActionButton { text: "Geri dön"; onClicked: player.close() }
                }
            }
            Rectangle {
                visible: player.nextCountdown > 0
                anchors.right: parent.right
                anchors.rightMargin: 28
                anchors.bottom: parent.bottom
                anchors.bottomMargin: 150
                width: 310
                height: continuationContent.implicitHeight + 36
                radius: 12
                color: "#1C1A1D"
                border.color: "#1FFFFFFF"
                ColumnLayout {
                    id: continuationContent
                    anchors.fill: parent
                    anchors.margins: 18
                    spacing: 12
                    RowLayout {
                        spacing: 6
                        PlayerIcon { name: "next"; ink: "#B8B1B6"; implicitWidth: 16; implicitHeight: 16 }
                        Text {
                            text: player.nextCountdown + " sn içinde sonraki bölüm"
                            color: "#B8B1B6"
                            font.family: "Segoe UI"
                            font.pixelSize: 13
                            font.weight: Font.Medium
                        }
                    }
                    Text {
                        text: player.nextItem.title || "Sonraki bölüm"
                        textFormat: Text.PlainText
                        color: "#F9F6F3"
                        font.family: "Segoe UI"
                        font.pixelSize: 18
                        font.weight: Font.DemiBold
                        wrapMode: Text.WordWrap
                        maximumLineCount: 2
                        elide: Text.ElideRight
                        Layout.fillWidth: true
                    }
                    RowLayout {
                        spacing: 8
                        ActionButton { text: "Şimdi izle"; prominent: true; onClicked: player.playNext() }
                        ActionButton { text: "İptal"; onClicked: player.cancelNext() }
                    }
                }
            }
            Item {
                id: footer
                anchors.bottom: parent.bottom
                width: parent.width
                height: footerContents.implicitHeight + 51
                // Keep the first input after idle actionable, even before the next frame.
                visible: controlsWindow.chromeVisible || opacity > 0
                enabled: controlsWindow.chromeVisible
                opacity: controlsWindow.chromeVisible ? 1 : 0
                Behavior on opacity {
                    enabled: !controlsWindow.chromeVisible
                    NumberAnimation { duration: 160; easing.type: Easing.OutQuad }
                }
                Rectangle {
                    anchors.fill: parent
                    gradient: Gradient {
                        GradientStop { position: 0; color: "transparent" }
                        GradientStop { position: 1; color: "#E0000000" }
                    }
                }
                ColumnLayout {
                    id: footerContents
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.bottom: parent.bottom
                    anchors.leftMargin: 26
                    anchors.rightMargin: 26
                    anchors.bottomMargin: 17
                    spacing: 9
                    RowLayout {
                        visible: !player.live
                        Layout.fillWidth: true
                        spacing: 12
                        Text { text: videoWindow.clock(timeline.pressed ? timeline.value : player.positionMs); color: "white"; font.family: "Segoe UI"; font.pixelSize: 13; font.features: { "tnum": 1 } }
                        PlayerSlider {
                            id: timeline
                            objectName: "playerTimeline"
                            Layout.fillWidth: true
                            from: 0
                            to: Math.max(1, player.durationMs)
                            stepSize: 10000
                            tint: "#FF5261"
                            property real pendingSeek: 0
                            Binding {
                                target: timeline
                                property: "value"
                                value: player.positionMs
                                when: !timeline.pressed
                                restoreMode: Binding.RestoreNone
                            }
                            enabled: player.durationMs > 0
                            Accessible.name: "Oynatma konumu"
                            onMoved: {
                                pendingSeek = value
                                if (player.nextCountdown > 0) player.cancelNext()
                                player.interact()
                                if (!pressed) player.seek(Math.round(pendingSeek))
                            }
                            onPressedChanged: {
                                if (pressed) pendingSeek = value
                                else player.seek(Math.round(pendingSeek))
                                player.interact()
                            }
                        }
                        Text { text: videoWindow.clock(player.durationMs); color: "#B8FFFFFF"; font.family: "Segoe UI"; font.pixelSize: 13; font.features: { "tnum": 1 } }
                    }
                    RowLayout {
                        id: tools
                        objectName: "playerTools"
                        Layout.fillWidth: true
                        spacing: 8
                        PlayerToolButton {
                            objectName: "playerPlaybackAction"
                            prominent: true
                            iconName: player.playing ? "pause" : "play"
                            accessibleLabel: player.playing ? "Duraklat" : "Oynat"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: videoWindow.togglePlayback()
                        }
                        PlayerToolButton {
                            objectName: "playerPreviousChannelAction"
                            visible: player.live
                            iconName: "previousChannel"
                            accessibleLabel: "Önceki kanal"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: videoWindow.changeChannel(-1)
                        }
                        PlayerToolButton {
                            objectName: "playerNextChannelAction"
                            visible: player.live
                            iconName: "nextChannel"
                            accessibleLabel: "Sonraki kanal"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: videoWindow.changeChannel(1)
                        }
                        PlayerToolButton {
                            objectName: "playerSeekBackAction"
                            visible: !player.live
                            enabled: player.durationMs > 0
                            iconName: "seekBack"
                            accessibleLabel: "10 saniye geri sar"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: videoWindow.seekBy(-10)
                        }
                        PlayerToolButton {
                            objectName: "playerSeekAheadAction"
                            visible: !player.live
                            enabled: player.durationMs > 0
                            iconName: "seekAhead"
                            accessibleLabel: "10 saniye ileri sar"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: videoWindow.seekBy(10)
                        }
                        PlayerToolButton {
                            objectName: "playerNextEpisodeAction"
                            visible: player.item.kind === "episode" && !!player.nextItem.id
                            iconName: "next"
                            accessibleLabel: "Sonraki bölüm"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: player.playNext()
                        }
                        Row {
                            spacing: 2
                            PlayerToolButton {
                                objectName: "playerMuteAction"
                                property bool silent: player.muted || player.volume === 0
                                iconName: silent ? "muted" : "volume"
                                accessibleLabel: silent ? "Sesi aç" : "Sesi kapat"
                                onHoveredChanged: if (hovered) player.interact()
                                onClicked: {
                                    if (!player.volume) videoWindow.adjustVolume(videoWindow.lastVolume)
                                    else player.setMuted(!player.muted)
                                }
                            }
                            PlayerSlider {
                                id: volumeSlider
                                objectName: "playerVolume"
                                width: 64
                                anchors.verticalCenter: parent.verticalCenter
                                from: 0
                                to: 100
                                stepSize: 1
                                value: player.volume
                                Accessible.name: "Ses seviyesi"
                                onMoved: videoWindow.adjustVolume(value)
                            }
                        }
                        Item { Layout.fillWidth: true; Layout.minimumWidth: 4 }
                        PlayerToolButton {
                            id: audioButton
                            objectName: "playerAudioAction"
                            iconName: "audio"
                            accessibleLabel: "Ses parçaları"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: controlsWindow.openPanel(audioMenu, this)
                        }
                        PlayerToolButton {
                            id: subtitleButton
                            objectName: "playerSubtitleAction"
                            iconName: "subtitles"
                            accessibleLabel: "Altyazılar"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: controlsWindow.openPanel(subtitleMenu, this)
                        }
                        PlayerToolButton {
                            id: episodeButton
                            objectName: "playerEpisodesAction"
                            visible: player.item.kind === "episode"
                            iconName: "episodes"
                            accessibleLabel: "Sezonlar ve bölümler"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: {
                                const item = player.item
                                const detail = repository.seriesDetail
                                if (item.seriesID && (!detail.series || String(detail.series.id) !== String(item.seriesID)))
                                    repository.showSeries({ id: item.seriesID, kind: "series", title: item.seriesTitle || player.title, scope: item.scope })
                                controlsWindow.openPanel(episodeMenu, this)
                            }
                        }
                        PlayerToolButton {
                            id: guideButton
                            objectName: "playerGuideAction"
                            visible: player.live
                            iconName: "guide"
                            accessibleLabel: "Yayın akışı"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: controlsWindow.openPanel(guidePanel, this)
                        }
                        PlayerToolButton {
                            id: settingsButton
                            objectName: "playerSettingsAction"
                            iconName: "settings"
                            accessibleLabel: "Oynatıcı ayarları"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: controlsWindow.openPanel(settingsPanel, this)
                        }
                        PlayerToolButton {
                            objectName: "playerFullscreenAction"
                            iconName: player.fullScreen ? "exitFullscreen" : "fullscreen"
                            accessibleLabel: player.fullScreen ? "Tam ekrandan çık" : "Tam ekran"
                            onHoveredChanged: if (hovered) player.interact()
                            onClicked: player.setFullScreen(!player.fullScreen)
                        }
                    }
                }
            }
            PlayerMenu {
                id: audioMenu
                parent: controlsWindow.contentItem
                objectName: "playerAudioMenu"
                title: "Ses"
                PlayerMenuItem { visible: !player.audioTracks.length; height: visible ? implicitHeight : 0; enabled: false; text: "Kullanılabilir parça bulunamadı." }
                Instantiator {
                    model: player.audioTracks
                    delegate: PlayerMenuItem {
                        required property var modelData
                        required property int index
                        text: videoWindow.trackName(modelData, index)
                        checkable: true
                        checked: player.audioTrack === videoWindow.trackID(modelData, index)
                        onTriggered: { player.selectAudio(videoWindow.trackID(modelData, index)); player.interact() }
                    }
                    onObjectAdded: (index, object) => audioMenu.insertItem(index + 1, object)
                    onObjectRemoved: (index, object) => audioMenu.removeItem(object)
                }
            }
            PlayerMenu {
                id: subtitleMenu
                parent: controlsWindow.contentItem
                objectName: "playerSubtitleMenu"
                title: "Altyazı"
                PlayerMenuItem { text: "Kapalı"; checkable: true; checked: player.subtitleTrack === -1; onTriggered: player.selectSubtitle(-1) }
                Instantiator {
                    model: player.subtitleTracks.filter(function(track) { return track.id !== -1 })
                    delegate: PlayerMenuItem {
                        required property var modelData
                        required property int index
                        text: videoWindow.trackName(modelData, index)
                        checkable: true
                        checked: player.subtitleTrack === videoWindow.trackID(modelData, index)
                        onTriggered: { player.selectSubtitle(videoWindow.trackID(modelData, index)); player.interact() }
                    }
                    onObjectAdded: (index, object) => subtitleMenu.insertItem(index + 1, object)
                    onObjectRemoved: (index, object) => subtitleMenu.removeItem(object)
                }
            }
            PlayerEpisodes {
                id: episodeMenu
                parent: controlsWindow.contentItem
                objectName: "playerEpisodeMenu"
            }
            Popup {
                id: settingsPanel
                parent: controlsWindow.contentItem
                objectName: "playerSettingsMenu"
                popupType: Popup.Item
                width: 350
                padding: 20
                focus: true
                closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
                background: Rectangle { radius: 12; color: "#1C1A1D"; border.color: "#1FFFFFFF" }
                contentItem: ColumnLayout {
                    spacing: 20
                    Text { text: "Oynatıcı"; color: "#F9F6F3"; font.family: "Segoe UI"; font.pixelSize: 16; font.weight: Font.Bold }
                    ColumnLayout {
                        visible: !player.live
                        spacing: 9
                        Text { text: "Oynatma hızı"; color: "#B8B1B6"; font.family: "Segoe UI"; font.pixelSize: 13 }
                        RowLayout {
                            spacing: 5
                            Repeater {
                                model: [0.5, 0.75, 1, 1.25, 1.5, 2]
                                PlayerChoice {
                                    required property real modelData
                                    objectName: "playerRate-" + modelData
                                    text: String(modelData).replace(".", ",") + "×"
                                    selected: player.rate === modelData
                                    onClicked: { player.setRate(modelData); player.interact() }
                                }
                            }
                        }
                    }
                    ColumnLayout {
                        spacing: 9
                        Text { text: "Görüntü oranı"; color: "#B8B1B6"; font.family: "Segoe UI"; font.pixelSize: 13 }
                        RowLayout {
                            spacing: 8
                            Repeater {
                                model: ["Otomatik", "16:9", "4:3"]
                                PlayerChoice {
                                    required property string modelData
                                    objectName: "playerAspect-" + modelData
                                    text: modelData
                                    selected: player.aspect === modelData
                                    onClicked: { player.setAspect(modelData); player.interact() }
                                }
                            }
                        }
                    }
                    RowLayout {
                        visible: player.live
                        spacing: 12
                        Text { text: "Ses"; color: "#B8B1B6"; font.family: "Segoe UI"; font.pixelSize: 13 }
                        PlayerSlider { Layout.fillWidth: true; from: 0; to: 100; value: player.volume; Accessible.name: "Ses seviyesi"; onMoved: videoWindow.adjustVolume(value) }
                    }
                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 10
                        Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#1FFFFFFF" }
                        RowLayout {
                            Layout.fillWidth: true
                            Text { text: "Boşluk  Oynat / duraklat"; color: "#B8B1B6"; font.family: "Segoe UI"; font.pixelSize: 12 }
                            Item { Layout.fillWidth: true }
                            Text { text: player.live ? "↑ ↓  Kanal değiştir" : "← →  10 sn sar"; color: "#B8B1B6"; font.family: "Segoe UI"; font.pixelSize: 12 }
                        }
                    }
                }
            }
            Popup {
                id: guidePanel
                parent: controlsWindow.contentItem
                objectName: "playerGuideMenu"
                popupType: Popup.Item
                width: 352
                height: repository.programmes.length ? 330 : 118
                padding: 18
                focus: true
                closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
                background: Rectangle { radius: 12; color: "#1C1A1D"; border.color: "#1FFFFFFF" }
                contentItem: ColumnLayout {
                    spacing: 12
                    Text { text: "Yayın akışı"; color: "#F9F6F3"; font.family: "Segoe UI"; font.pixelSize: 16; font.weight: Font.DemiBold }
                    Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#1FFFFFFF" }
                    Text {
                        visible: !repository.programmes.length
                        text: "Bu kanal için yayın akışı bilgisi bulunmuyor."
                        color: "#B8B1B6"
                        font.family: "Segoe UI"
                        font.pixelSize: 13
                        wrapMode: Text.WordWrap
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                    }
                    ListView {
                        visible: repository.programmes.length > 0
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        clip: true
                        activeFocusOnTab: true
                        spacing: 2
                        model: guidePanel.visible ? repository.programmes : []
                        ScrollIndicator.vertical: ScrollIndicator {}
                        delegate: Rectangle {
                            id: slot
                            required property var modelData
                            readonly property bool current: modelData.startsAt <= videoWindow.guideTime && modelData.endsAt > videoWindow.guideTime
                            readonly property date startTime: new Date(modelData.startsAt)
                            width: ListView.view.width
                            height: listing.implicitHeight + 20
                            color: current ? "#12F9F6F3" : "transparent"
                            radius: 6
                            RowLayout {
                                id: listing
                                anchors.fill: parent
                                anchors.margins: 10
                                spacing: 14
                                ColumnLayout {
                                    Layout.alignment: Qt.AlignTop
                                    Layout.minimumWidth: 62
                                    spacing: 3
                                    Text {
                                        text: slot.startTime.toLocaleTimeString(Qt.locale("tr_TR"), "HH:mm")
                                        color: slot.current ? "#F9F6F3" : "#B8B1B6"
                                        font.family: "Segoe UI"
                                        font.pixelSize: 13
                                        font.weight: Font.DemiBold
                                    }
                                    Text {
                                        visible: slot.startTime.toDateString() !== new Date(videoWindow.guideTime).toDateString()
                                        text: slot.startTime.toLocaleDateString(Qt.locale("tr_TR"), "d MMM")
                                        color: "#B8B1B6"
                                        font.family: "Segoe UI"
                                        font.pixelSize: 11
                                    }
                                }
                                Text {
                                    text: slot.modelData.title
                                    textFormat: Text.PlainText
                                    color: "#F9F6F3"
                                    font.family: "Segoe UI"
                                    font.pixelSize: 13
                                    font.weight: slot.current ? Font.DemiBold : Font.Normal
                                    wrapMode: Text.Wrap
                                    Layout.fillWidth: true
                                }
                                RowLayout {
                                    visible: slot.current
                                    spacing: 5
                                    PlayerIcon { name: "broadcast"; ink: "#FF5261"; implicitWidth: 14; implicitHeight: 14 }
                                    Text { text: "Yayında"; color: "#FF5261"; font.family: "Segoe UI"; font.pixelSize: 12; font.weight: Font.DemiBold }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
