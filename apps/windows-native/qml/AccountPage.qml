pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ScrollView {
    id: page
    clip: true
    contentWidth: availableWidth
    contentHeight: sections.implicitHeight + 64
    ScrollBar.horizontal.policy: ScrollBar.AlwaysOff
    background: Rectangle { color: "#100f11" }

    // Keep contact details out of the item tree when leaving the signed-in screen.
    readonly property var account: visible && repository.authenticated ? repository.account : ({})
    readonly property string fullName: [account.firstName, account.lastName].filter(part => !!part).join(" ")
    readonly property string connected: {
        if (!visible || !repository.authenticated) return "";
        return repository.codeSuffix ? "•••• " + repository.codeSuffix : "";
    }
    onVisibleChanged: {
        if (!visible) {
            logoutDialog.close();
            if (contentItem) contentItem.contentY = 0;
        }
    }

    component Caption: Text {
        color: "#f9f6f3"
        font.pixelSize: 14
        textFormat: Text.PlainText
    }
    component Heading: Caption {
        font.pixelSize: 16
        font.weight: Font.DemiBold
        Accessible.role: Accessible.Heading
    }
    component Divider: Rectangle {
        Layout.fillWidth: true
        implicitHeight: 1
        color: "#1fffffff"
    }
    component AccountField: RowLayout {
        id: field
        required property string label
        required property string value
        property bool alignedRight: false
        Layout.fillWidth: true
        visible: !!value
        spacing: alignedRight ? 14 : 24
        Caption {
            Layout.preferredWidth: field.alignedRight ? implicitWidth : 142
            Layout.alignment: Qt.AlignTop
            text: field.label
            color: "#b8b1b6"
        }
        Caption {
            Layout.fillWidth: true
            Layout.preferredWidth: 0
            horizontalAlignment: field.alignedRight ? Text.AlignRight : Text.AlignLeft
            text: field.value
            wrapMode: Text.Wrap
        }
    }
    component AccountLink: Button {
        id: link
        property string glyph
        hoverEnabled: true
        focusPolicy: Qt.StrongFocus
        horizontalPadding: 0
        verticalPadding: 5
        opacity: !enabled ? 0.45 : down ? 0.68 : 1
        background: Rectangle {
            radius: 5
            color: "transparent"
            border.color: link.visualFocus ? "#f9f6f3" : "transparent"
        }
        contentItem: RowLayout {
            spacing: 7
            MacIcon {
                visible: !!link.glyph
                name: link.glyph
                size: 15
                color: "#f9f6f3"
            }
            Caption {
                text: link.text
                font.pixelSize: 13
                font.weight: Font.Medium
                font.underline: link.hovered
            }
        }
    }

    ColumnLayout {
        id: sections
        width: Math.max(0, Math.min(850, page.availableWidth - 64))
        x: 32
        y: 32
        spacing: 28

        Heading {
            text: "Hesabım"
            font.pixelSize: 35
            font.weight: Font.Bold
            font.letterSpacing: -1.1
        }

        Rectangle {
            Layout.fillWidth: true
            implicitHeight: identity.implicitHeight + 44
            color: "#1c1a1d"
            radius: 12
            ColumnLayout {
                id: identity
                anchors.fill: parent
                anchors.margins: 22
                spacing: 17
                RowLayout {
                    Layout.fillWidth: true
                    Heading { Layout.fillWidth: true; text: "Hesap bilgileri" }
                    AccountLink {
                        objectName: "openAccount"
                        text: "Web’de aç"
                        Accessible.name: "Hesap ayarlarını tarayıcıda aç"
                        onClicked: repository.openWebsite("account")
                    }
                }
                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 10
                    AccountField { label: "Ad soyad"; value: page.fullName }
                    AccountField { label: "Giriş e-postası"; value: page.account.email || "" }
                    AccountField { label: "İletişim telefonu"; value: page.account.phone || "" }
                    AccountField { label: "Bağlı hesap"; value: page.account.email ? "" : page.connected }
                    AccountField {
                        label: "Cihaz"
                        value: !page.account.email && !page.connected ? "Bu bilgisayar · Windows" : ""
                    }
                }
            }
        }

        Rectangle {
            Layout.fillWidth: true
            implicitHeight: packageInfo.implicitHeight + 46
            color: "#1c1a1d"
            radius: 12
            ColumnLayout {
                id: packageInfo
                anchors.fill: parent
                anchors.margins: 23
                spacing: 17
                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 6
                    Caption {
                        text: "İzleme paketi"
                        color: "#b8b1b6"
                        font.pixelSize: 13
                        font.weight: Font.Medium
                    }
                    Heading {
                        Layout.fillWidth: true
                        text: page.account.packageTitle || (page.account.canPlay ? "Aktif paket" : "İzleme erişimi")
                        font.pixelSize: 26
                        wrapMode: Text.Wrap
                    }
                }
                Divider {}
                AccountField {
                    label: "Erişim"
                    value: page.account.canPlay ? (page.account.trial ? "Deneme süren aktif" : "Paketin aktif") : "İzleme erişimin kapalı"
                    alignedRight: true
                }
                AccountField {
                    label: "İzleme erişiminin sonu"
                    value: repository.expiresAt > 0 ? new Date(repository.expiresAt).toLocaleString(Qt.locale("tr_TR"), "d MMMM yyyy HH:mm") : ""
                    alignedRight: true
                }
                Caption {
                    objectName: "accountTrialCountdown"
                    visible: repository.trialCountdownStatus !== "none"
                    text: repository.trialCountdownText
                    font.pixelSize: 15
                    font.weight: Font.DemiBold
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                }
                Caption {
                    visible: !!text
                    text: page.account.message || ""
                    color: "#b8b1b6"
                    font.pixelSize: 13
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                }
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 18
                    ActionButton {
                        objectName: "accountPackages"
                        text: "Paketleri görüntüle"
                        prominent: true
                        onClicked: repository.openWebsite("packages")
                    }
                    AccountLink {
                        objectName: "accountRefresh"
                        text: repository.busy ? "Yenileniyor…" : "Paket bilgisini yenile"
                        glyph: "refresh"
                        enabled: !repository.busy
                        onClicked: repository.refresh()
                    }
                    Item { Layout.fillWidth: true }
                }
                Caption {
                    visible: !!text
                    text: repository.error
                    color: "#ff5261"
                    font.pixelSize: 13
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                }
            }
        }

        ColumnLayout {
            Layout.fillWidth: true
            spacing: 13
            Heading { text: "Uygulama" }
            RowLayout {
                Layout.fillWidth: true
                Caption { Layout.fillWidth: true; text: "Flixify Pro " + appVersion }
                AccountLink {
                    text: "Güncellemeleri denetle"
                    onClicked: repository.openWebsite("downloads")
                }
            }
            Caption {
                Layout.fillWidth: true
                text: "Katalog ve favoriler bu bilgisayarda önbelleğe alınır. Video dosyaları akış sırasında oynatılır."
                color: "#b8b1b6"
                font.pixelSize: 13
                wrapMode: Text.Wrap
            }
            Switch {
                id: sound
                objectName: "posterSoundSwitch"
                Layout.fillWidth: true
                padding: 0
                spacing: 10
                text: "Afiş geçişlerinde ses çal"
                checked: repository.posterSoundEnabled
                onToggled: repository.setPosterSoundEnabled(checked)
                contentItem: Caption {
                    text: sound.text
                    rightPadding: sound.indicator.width + sound.spacing
                    verticalAlignment: Text.AlignVCenter
                }
                indicator: Rectangle {
                    implicitWidth: 35
                    implicitHeight: 21
                    x: sound.width - width
                    y: (sound.height - height) / 2
                    radius: 11
                    color: sound.checked ? "#bd263c" : "#4a474b"
                    border.color: sound.visualFocus ? "#f9f6f3" : "#1fffffff"
                    Rectangle {
                        x: sound.checked ? parent.width - width - 3 : 3
                        y: 3
                        width: 15
                        height: 15
                        radius: 8
                        color: "#f9f6f3"
                    }
                }
            }
            Caption {
                text: "Oynat veya duraklat   Boşluk     ·     10 saniye sar   ←  →     ·     Oynatıcıdan çık   Esc"
                color: "#b8b1b6"
                font.pixelSize: 13
                wrapMode: Text.Wrap
                Layout.fillWidth: true
            }
        }
        Divider {}
        RowLayout {
            Layout.fillWidth: true
            AccountLink {
                text: "Destek"
                glyph: "info"
                onClicked: repository.openWebsite("support")
            }
            Item { Layout.fillWidth: true }
            AccountLink {
                objectName: "accountLogout"
                text: "Çıkış yap"
                glyph: "logout"
                onClicked: logoutDialog.open()
            }
        }
    }

    Popup {
        id: logoutDialog
        parent: Overlay.overlay
        anchors.centerIn: parent
        width: 420
        modal: true
        focus: true
        padding: 26
        onOpened: cancelLogout.forceActiveFocus(Qt.PopupFocusReason)
        closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
        Overlay.modal: Rectangle { color: "#80000000" }
        background: Rectangle {
            color: "#1c1a1d"
            radius: 14
            border.color: "#1fffffff"
        }
        contentItem: ColumnLayout {
            spacing: 22
            Heading {
                text: "Bu bilgisayarda oturumu kapatmak istiyor musun?"
                wrapMode: Text.Wrap
                Layout.fillWidth: true
            }
            RowLayout {
                Layout.alignment: Qt.AlignRight
                spacing: 12
                ActionButton {
                    id: cancelLogout
                    text: "Vazgeç"
                    onClicked: logoutDialog.close()
                }
                ActionButton {
                    objectName: "confirmLogout"
                    text: "Çıkış yap"
                    prominent: true
                    onClicked: {
                        logoutDialog.close();
                        repository.logout();
                    }
                }
            }
        }
    }
}
