import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: access
    property bool manual: false
    property bool qrSurfaceVisible: !manual && Application.state === Qt.ApplicationActive &&
                                    visible && !repository.bootstrapping && !repository.authenticated && !repository.welcomeVisible
    property bool qrLifecycleReady: false
    property bool qrLifecycleActive: false

    // Coalesce changes so transient visibility during a state update cannot create
    // a second challenge. Stop polling synchronously before accepting credentials.
    function reconcileQrSurface() {
        if (!qrLifecycleReady || qrLifecycleActive === qrSurfaceVisible)
            return;
        qrLifecycleActive = qrSurfaceVisible;
        if (qrLifecycleActive) repository.startDeviceLogin();
        else repository.cancelDeviceLogin();
    }
    function startPairing() {
        qrLifecycleActive = qrSurfaceVisible;
        repository.startDeviceLogin();
    }
    function enterEmailMode() {
        if (manual) return;
        manual = true;
        reconcileQrSurface();
    }
    onQrSurfaceVisibleChanged: Qt.callLater(access.reconcileQrSurface)
    Component.onCompleted: {
        qrLifecycleReady = true;
        Qt.callLater(access.reconcileQrSurface);
    }
    Component.onDestruction: {
        qrLifecycleReady = false;
        repository.cancelDeviceLogin();
        repository.cancelEmailLogin();
    }

    function pairingMessage() {
        switch (repository.pairingStatus) {
        case "starting": return "QR kodu hazırlanıyor…";
        case "retrying": return "Bağlantı yeniden deneniyor…";
        case "delivery": return "Onayın sonucu kontrol ediliyor…";
        case "denied": return "Telefonundan girişe izin verilmedi.";
        case "expired": return "Giriş isteğinin süresi doldu.";
        case "cancelled": return "Giriş isteği iptal edildi.";
        case "complete": return "Bu giriş isteği tamamlandı.";
        default: return "";
        }
    }

    component LoginField: TextField {
        id: field
        Layout.fillWidth: true
        Layout.preferredHeight: 42
        leftPadding: 13
        rightPadding: 13
        font.pixelSize: 15
        color: "#f9f6f3"
        placeholderTextColor: "#9e989d"
        selectionColor: "#bd263c"
        selectedTextColor: "white"
        selectByMouse: true
        readOnly: repository.emailLoginPending
        background: Rectangle {
            color: "#1c1a1d"
            radius: 8
            border.color: field.activeFocus ? "#c7ffffff" : "#33ffffff"
            border.width: field.activeFocus ? 2 : 1
        }
    }

    AccessFrame {
        anchors.fill: parent
        visible: !repository.welcomeVisible
        form: ColumnLayout {
            id: signIn
            spacing: 16
            property bool passwordless: false
            readonly property bool challenge: repository.emailCodePending
            readonly property bool pending: repository.emailLoginPending
            readonly property bool ready: !linked && !pending && !repository.busy
            readonly property bool linked: repository.authenticated
            readonly property bool reloadAccount: repository.pairingStatus === "bootstrap_error"
            readonly property bool hasQr: !!repository.pairingQrSource && !!repository.pairingCode

            function clearFields() {
                password.clear();
                code.clear();
                email.clear();
                passwordless = false;
            }
            function submit() {
                if (!emailLogin.enabled) return;
                access.enterEmailMode();
                if (challenge) repository.verifyEmailCode(code.text);
                else if (passwordless) repository.requestEmailCode(email.text.trim());
                else repository.loginWithPassword(email.text.trim(), password.text);
            }
            onLinkedChanged: {
                if (linked) {
                    clearFields();
                    access.manual = false;
                }
            }
            onChallengeChanged: {
                code.clear();
                if (challenge) Qt.callLater(function() {
                    if (signIn.challenge && signIn.visible) code.forceActiveFocus();
                });
            }

            ColumnLayout {
                spacing: 9
                Layout.fillWidth: true
                Text {
                    Layout.fillWidth: true
                    text: signIn.linked ? (signIn.reloadAccount ? "Hesabını yükle" : "Giriş onaylandı")
                                        : signIn.challenge ? "Giriş kodunu gir" : "Giriş yap"
                    color: "#f9f6f3"
                    font.pixelSize: 39
                    font.weight: Font.Bold
                    font.letterSpacing: -1.4
                    wrapMode: Text.WordWrap
                    Accessible.role: Accessible.Heading
                }
                Text {
                    Layout.fillWidth: true
                    text: signIn.linked
                        ? (signIn.reloadAccount ? "Oturumun açık. Hesap bilgilerini yeniden yükleyebilirsin." : "Hesabın yükleniyor…")
                        : signIn.challenge ? repository.maskedEmail + " adresine gönderilen 6 haneli kodu gir."
                        : signIn.passwordless ? "E-posta adresine tek kullanımlık bir giriş kodu göndereceğiz."
                        : "Flixify hesabının e-posta adresini ve şifreni gir."
                    textFormat: Text.PlainText
                    color: "#b8b1b6"
                    font.pixelSize: 15
                    wrapMode: Text.WordWrap
                }
            }

            ColumnLayout {
                visible: signIn.linked
                Layout.fillWidth: true
                spacing: 18
                BusyIndicator { running: visible; visible: !signIn.reloadAccount }
                ActionButton {
                    objectName: "pairingBootstrapRetry"
                    Layout.fillWidth: true
                    text: "Hesabımı yükle"
                    prominent: true
                    visible: signIn.reloadAccount
                    enabled: !repository.busy
                    onClicked: repository.retryDeviceBootstrap()
                }
                AccessLink {
                    visible: signIn.reloadAccount
                    text: "Başka hesapla giriş yap"
                    enabled: !repository.busy
                    onClicked: repository.logout()
                }
            }

            ColumnLayout {
                Layout.fillWidth: true
                visible: !signIn.linked
                spacing: 10
                LoginField {
                    id: email
                    objectName: "emailAddress"
                    visible: !signIn.challenge
                    placeholderText: "E-posta adresi"
                    Accessible.name: placeholderText
                    inputMethodHints: Qt.ImhEmailCharactersOnly | Qt.ImhNoPredictiveText
                    maximumLength: 254
                    onTextEdited: access.enterEmailMode()
                    onAccepted: {
                        if (signIn.passwordless) signIn.submit();
                        else password.forceActiveFocus();
                    }
                }
                LoginField {
                    id: password
                    objectName: "emailPassword"
                    visible: !signIn.passwordless && !signIn.challenge
                    placeholderText: "Şifre"
                    Accessible.name: placeholderText
                    echoMode: TextInput.Password
                    inputMethodHints: Qt.ImhHiddenText | Qt.ImhSensitiveData | Qt.ImhNoPredictiveText
                    maximumLength: 128
                    onTextEdited: access.enterEmailMode()
                    onAccepted: signIn.submit()
                }
                LoginField {
                    id: code
                    objectName: "emailOneTimeCode"
                    visible: signIn.challenge
                    placeholderText: "6 haneli giriş kodu"
                    Accessible.name: placeholderText
                    inputMethodHints: Qt.ImhDigitsOnly | Qt.ImhSensitiveData | Qt.ImhNoPredictiveText
                    maximumLength: 6
                    validator: RegularExpressionValidator { regularExpression: /[0-9]{0,6}/ }
                    onAccepted: signIn.submit()
                }
                ActionButton {
                    id: emailLogin
                    objectName: "emailLoginAction"
                    text: signIn.pending ? "Lütfen bekle…"
                        : signIn.challenge ? "Kodu doğrula"
                        : signIn.passwordless ? "E-postama kod gönder" : "Giriş yap"
                    prominent: true
                    Layout.fillWidth: true
                    Layout.preferredHeight: 44
                    enabled: signIn.ready && (signIn.challenge ? code.acceptableInput && code.length === 6
                           : email.text.trim().length > 0 && (signIn.passwordless || password.length > 0))
                    onClicked: signIn.submit()
                }
                RowLayout {
                    Layout.fillWidth: true
                    AccessLink {
                        objectName: "emailChangeMethod"
                        text: signIn.challenge ? "Geri" : signIn.passwordless ? "Şifremle giriş yap" : "Şifresiz giriş yap"
                        enabled: signIn.ready
                        onClicked: {
                            access.enterEmailMode();
                            signIn.passwordless = signIn.challenge || !signIn.passwordless;
                            repository.cancelEmailLogin();
                            password.clear();
                            code.clear();
                            email.forceActiveFocus();
                        }
                    }
                    Item { Layout.fillWidth: true }
                    AccessLink {
                        objectName: "emailResend"
                        visible: signIn.challenge
                        text: repository.emailResendSeconds > 0 ? "Tekrar gönder (" + repository.emailResendSeconds + " sn)" : "Tekrar gönder"
                        enabled: signIn.ready && repository.emailResendSeconds === 0
                        onClicked: {
                            code.clear();
                            repository.requestEmailCode(email.text.trim());
                            code.forceActiveFocus();
                        }
                    }
                    AccessLink {
                        objectName: "switchToQr"
                        visible: access.manual && !signIn.challenge
                        enabled: signIn.ready
                        text: "QR kodla giriş yap"
                        onClicked: {
                            repository.cancelEmailLogin();
                            signIn.clearFields();
                            access.manual = false;
                            access.startPairing();
                        }
                    }
                }
                Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#1fffffff"; visible: !access.manual }
                RowLayout {
                    Layout.fillWidth: true
                    visible: !access.manual
                    spacing: 18
                    Rectangle {
                        visible: signIn.hasQr
                        color: "white"
                        radius: 8
                        implicitWidth: 164
                        implicitHeight: 164
                        Layout.alignment: Qt.AlignVCenter
                        Image {
                            objectName: "pairingQrImage"
                            anchors.fill: parent
                            anchors.margins: 10
                            source: signIn.hasQr && !access.manual ? repository.pairingQrSource : ""
                            fillMode: Image.PreserveAspectFit
                            smooth: false
                            cache: false
                            Accessible.name: "Telefonunla okutabileceğin Flixify giriş QR kodu"
                            Accessible.role: Accessible.Graphic
                        }
                    }
                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 6
                        Text {
                            text: "Telefonla giriş"
                            color: "#f9f6f3"
                            font.pixelSize: 16
                            font.weight: Font.DemiBold
                        }
                        Text {
                            Layout.fillWidth: true
                            visible: signIn.hasQr
                            text: "QR kodu tara. Hesabını kontrol edip girişi onayla."
                            wrapMode: Text.WordWrap
                            color: "#b8b1b6"
                            font.pixelSize: 13
                        }
                        Text {
                            visible: signIn.hasQr
                            text: repository.pairingCode
                            color: "#f9f6f3"
                            font.family: "Consolas"
                            font.pixelSize: 21
                            font.weight: Font.DemiBold
                            font.letterSpacing: 1
                            Accessible.name: "Eşleştirme kodu " + text
                        }
                        Text {
                            Layout.fillWidth: true
                            text: access.pairingMessage() || (signIn.hasQr && repository.pairingRemaining > 0
                                ? "Kalan süre " + repository.pairingRemaining + " sn" : "")
                            visible: !!text
                            font.pixelSize: 13
                            color: "#b8b1b6"
                            wrapMode: Text.WordWrap
                        }
                        RowLayout {
                            spacing: 16
                            AccessLink {
                                objectName: "pairingRenew"
                                text: signIn.hasQr ? "QR’ı yenile" : "QR ile giriş yap"
                                enabled: repository.pairingStatus !== "starting" && !repository.busy
                                onClicked: access.startPairing()
                            }
                            AccessLink {
                                objectName: "pairingCancel"
                                visible: signIn.hasQr
                                text: "İptal"
                                onClicked: { access.enterEmailMode(); email.forceActiveFocus(); }
                            }
                        }
                    }
                }
                Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#1fffffff" }
                RowLayout {
                    enabled: signIn.ready
                    spacing: 6
                    Text { text: "Hesabın yok mu?"; color: "#b8b1b6"; font.pixelSize: 14 }
                    AccessLink {
                        objectName: "registerAction"
                        text: "Hesap oluştur"
                        onClicked: repository.openWebsite("register")
                    }
                }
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
    }
    AccessWelcome { anchors.fill: parent; visible: repository.welcomeVisible }
}
