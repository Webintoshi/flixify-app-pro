import QtQuick
import QtQuick.Layouts

AccessFrame {
    id: expired
    objectName: "expiredAccessPage"
    readonly property var account: repository.account || ({})
    readonly property string identity: {
        if (!visible || !repository.authenticated) return "";
        const email = account.email || "";
        const separator = email.indexOf("@");
        if (separator > 0) return email.slice(0, Math.min(2, separator)) + "•••" + email.slice(separator);
        return repository.codeSuffix ? "•••• " + repository.codeSuffix : "";
    }
    maxFormWidth: 420

    form: ColumnLayout {
        spacing: 26
        ColumnLayout {
            Layout.fillWidth: true
            spacing: 9
            Text {
                Layout.fillWidth: true
                text: "İzleme erişimin"
                color: "#f9f6f3"
                font.pixelSize: 39
                font.weight: Font.Bold
                font.letterSpacing: -1.4
                wrapMode: Text.WordWrap
                Accessible.role: Accessible.Heading
            }
            Text {
                Layout.fillWidth: true
                text: expired.account.message && expired.account.message !== "İzleme erişimin açık."
                      ? expired.account.message : "Aktif izleme erişimin bulunmuyor."
                textFormat: Text.PlainText
                color: "#b8b1b6"
                font.pixelSize: 15
                wrapMode: Text.WordWrap
            }
        }
        Rectangle {
            visible: !!expired.account.packageTitle || !!expired.identity
            Layout.fillWidth: true
            implicitHeight: details.implicitHeight + 46
            color: "#1c1a1d"
            radius: 12
            ColumnLayout {
                id: details
                anchors.left: parent.left
                anchors.top: parent.top
                anchors.right: parent.right
                anchors.margins: 23
                spacing: 7
                Text {
                    visible: !!expired.account.packageTitle
                    text: "İzleme paketi"
                    color: "#b8b1b6"
                    font.pixelSize: 13
                    font.weight: Font.Medium
                }
                Text {
                    Layout.fillWidth: true
                    visible: !!expired.account.packageTitle
                    text: expired.account.packageTitle || ""
                    textFormat: Text.PlainText
                    wrapMode: Text.Wrap
                    color: "#f9f6f3"
                    font.pixelSize: 24
                    font.weight: Font.DemiBold
                }
                Text {
                    Layout.fillWidth: true
                    visible: !!expired.identity
                    text: "Bağlı hesap  " + expired.identity
                    elide: Text.ElideMiddle
                    textFormat: Text.PlainText
                    color: "#b8b1b6"
                    font.pixelSize: 14
                }
            }
        }
        ColumnLayout {
            Layout.fillWidth: true
            spacing: 12
            ActionButton {
                objectName: "expiredPackages"
                text: "Paketleri görüntüle"
                prominent: true
                Layout.fillWidth: true
                Layout.preferredHeight: 46
                onClicked: repository.openWebsite("packages")
            }
            ActionButton {
                objectName: "expiredRefresh"
                text: repository.busy ? "Denetleniyor…" : "Paket bilgisini yenile"
                enabled: !repository.busy
                Layout.fillWidth: true
                onClicked: repository.refresh()
            }
            Text {
                visible: !!repository.error
                text: repository.error
                textFormat: Text.PlainText
                color: "#ff5261"
                font.pixelSize: 13
                wrapMode: Text.WordWrap
                Layout.fillWidth: true
                Accessible.role: Accessible.AlertMessage
            }
        }
        Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#1fffffff" }
        RowLayout {
            Layout.fillWidth: true
            AccessLink {
                objectName: "expiredSupport"
                text: "Destek"
                onClicked: repository.openWebsite("support")
            }
            Item { Layout.fillWidth: true }
            AccessLink {
                objectName: "expiredLogout"
                text: "Başka hesapla giriş yap"
                onClicked: repository.logout()
            }
        }
    }
}
