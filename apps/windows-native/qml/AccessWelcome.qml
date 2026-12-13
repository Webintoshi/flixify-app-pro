import QtQuick
import QtQuick.Controls

Rectangle {
    id: welcome
    color: "#100f11"
    readonly property real side: Math.min(52, Math.max(28, width * 0.032))
    readonly property real panelHeight: Math.min(520, Math.max(300, height * 0.54))
    readonly property real inset: panelHeight < 375 || width < 1024 ? 24 : 35
    readonly property var offer: repository.welcome || ({})
    readonly property int selectedPrice: dual.checked ? (offer.dualPriceMinor || 0) : (offer.singlePriceMinor || 0)
    onVisibleChanged: if (!visible) dual.checked = false

    component OfferAction: AbstractButton {
        id: button
        required property bool paid
        hoverEnabled: true
        focusPolicy: Qt.StrongFocus
        enabled: !repository.busy
        implicitHeight: Math.min(62, welcome.panelHeight * 0.14)
        implicitWidth: label.implicitWidth + 2 * welcome.inset
        text: paid ? "Paketleri gör" : "Denemeyi başlat"
        Accessible.name: text
        Accessible.role: Accessible.Button
        opacity: !enabled ? 0.5 : down ? 0.78 : 1
        contentItem: Item {
            Row {
                id: label
                anchors.centerIn: parent
                spacing: 10
                layoutDirection: button.paid ? Qt.RightToLeft : Qt.LeftToRight
                MacIcon {
                    name: button.paid ? "next" : "play"
                    color: "#f9f6f3"
                    size: 18
                    anchors.verticalCenter: parent.verticalCenter
                }
                Text {
                    text: button.text
                    color: "#f9f6f3"
                    font.pixelSize: Math.min(23, welcome.panelHeight * 0.048, welcome.width * 0.022)
                    font.weight: Font.DemiBold
                }
            }
        }
        background: Rectangle {
            radius: 12
            color: button.paid ? (button.hovered ? "#cf3047" : "#bd263c") : (button.hovered ? "#373339" : "#282529")
            border.width: button.visualFocus ? 2 : 1
            border.color: button.visualFocus ? "#f9f6f3" : button.paid ? "transparent" : "#40ffffff"
        }
    }

    ScrollView {
        id: scroller
        anchors.fill: parent
        clip: true
        contentWidth: availableWidth
        contentHeight: Math.max(welcome.height, page.implicitHeight + 52)
        ScrollBar.horizontal.policy: ScrollBar.AlwaysOff
        Column {
            id: page
            width: Math.max(0, Math.min(1440, scroller.availableWidth - welcome.side * 2))
            x: Math.round((scroller.availableWidth - width) / 2)
            y: Math.max(26, Math.round((scroller.availableHeight - implicitHeight) / 2))

            Image {
                source: "qrc:/brand/flixify-logo.png"
                width: Math.min(240, page.width * 0.19)
                height: width * 0.27
                fillMode: Image.PreserveAspectFit
                Accessible.name: "Flixify Pro"
                Accessible.role: Accessible.Graphic
            }
            Text {
                topPadding: 24
                text: "Hoş geldin!"
                font.pixelSize: Math.min(72, page.width * 0.056)
                font.weight: Font.Bold
                font.letterSpacing: -2
                color: "#f9f6f3"
                Accessible.role: Accessible.Heading
            }
            Text {
                topPadding: 4
                bottomPadding: 28
                text: "Nasıl başlamak istersin?"
                font.pixelSize: Math.min(28, page.width * 0.024)
                color: "#b8b1b6"
            }

            Row {
                width: page.width
                spacing: 16
                Rectangle {
                    id: freeCard
                    width: Math.round((page.width - 16) * 0.365)
                    height: welcome.panelHeight
                    radius: 22
                    color: "#1c1a1d"
                    border.color: "#33ffffff"
                    Column {
                        anchors.fill: parent
                        anchors.margins: welcome.inset
                        spacing: 5
                        Rectangle {
                            width: welcome.panelHeight * 0.127
                            height: width
                            radius: width / 2
                            color: "transparent"
                            border.color: "#f9f6f3"
                            border.width: 2
                            MacIcon {
                                anchors.centerIn: parent
                                name: "play"
                                color: "#f9f6f3"
                                size: parent.width * 0.52
                            }
                        }
                        Text {
                            topPadding: 12
                            text: "Ücretsiz"
                            font.pixelSize: Math.min(welcome.panelHeight * 0.125, parent.width * 0.235)
                            font.weight: Font.Bold
                            font.letterSpacing: -2
                            color: "#f9f6f3"
                        }
                        Text {
                            text: "3 saat test"
                            font.pixelSize: welcome.panelHeight * 0.065
                            color: "#b8b1b6"
                        }
                    }
                    OfferAction {
                        objectName: "welcome-trial"
                        paid: false
                        anchors.left: parent.left
                        anchors.bottom: parent.bottom
                        anchors.margins: welcome.inset
                        width: Math.min(implicitWidth, freeCard.width - welcome.inset * 2)
                        onClicked: repository.chooseWelcome(false, 1)
                    }
                }

                Rectangle {
                    width: page.width - freeCard.width - 16
                    height: welcome.panelHeight
                    radius: 22
                    color: "#130b0d"
                    // A clipped image and gradient also work with Qt's software renderer.
                    Canvas {
                        id: movieArt
                        anchors.fill: parent
                        readonly property url photo: "qrc:/brand/welcome-theater.jpg"
                        onImageLoaded: requestPaint()
                        onVisibleChanged: if (visible && available) requestPaint()
                        onAvailableChanged: if (available) loadImage(photo)
                        onPaint: {
                            if (!isImageLoaded(photo)) return;
                            const ctx = getContext("2d");
                            ctx.clearRect(0, 0, width, height);
                            ctx.save();
                            ctx.beginPath();
                            ctx.roundedRect(0, 0, width, height, 22, 22);
                            ctx.clip();
                            const imageWidth = Math.max(width * 0.66, height * 0.75);
                            const imageHeight = imageWidth / 0.75;
                            ctx.drawImage(photo, width - imageWidth, (height - imageHeight) / 2, imageWidth, imageHeight);
                            const fade = ctx.createLinearGradient(width * 0.34, 0, width * 0.67, 0);
                            fade.addColorStop(0, "#130b0d");
                            fade.addColorStop(1, "rgba(19,11,13,0)");
                            ctx.fillStyle = fade;
                            ctx.fillRect(0, 0, width, height);
                            ctx.restore();
                        }
                    }
                    Rectangle { anchors.fill: parent; radius: 22; color: "transparent"; border.color: "#33ffffff" }

                    Column {
                        anchors.left: parent.left
                        anchors.top: parent.top
                        anchors.margins: welcome.inset
                        spacing: 5
                        Text {
                            text: "Yeni üyelere özel"
                            font.pixelSize: welcome.panelHeight * 0.057
                            font.weight: Font.DemiBold
                            color: "#f9f6f3"
                        }
                        Text {
                            topPadding: 6
                            text: "%50"
                            color: "#ff5261"
                            font.pixelSize: welcome.panelHeight * 0.253
                            font.weight: Font.Black
                            font.letterSpacing: -5
                            lineHeightMode: Text.FixedHeight
                            lineHeight: welcome.panelHeight * 0.257
                        }
                        Text {
                            text: "İndirim"
                            font.pixelSize: welcome.panelHeight * 0.123
                            font.weight: Font.Bold
                            font.letterSpacing: -2
                            color: "#f9f6f3"
                        }
                        Text {
                            text: "İlk ay " + Number(welcome.selectedPrice / 100).toLocaleCurrencyString(Qt.locale("tr_TR"), "₺")
                            color: "#ddd7db"
                            font.pixelSize: 14
                            visible: welcome.selectedPrice > 0
                        }
                    }
                    Row {
                        anchors.left: parent.left
                        anchors.bottom: parent.bottom
                        anchors.margins: welcome.inset
                        spacing: 16
                        OfferAction {
                            objectName: "welcome-monthly"
                            paid: true
                            onClicked: repository.chooseWelcome(true, dual.checked ? 2 : 1)
                        }
                        CheckBox {
                            id: dual
                            objectName: "welcomeDual"
                            anchors.verticalCenter: parent.verticalCenter
                            enabled: !repository.busy
                            text: "Çift kullanıcı"
                            spacing: 8
                            indicator: Rectangle {
                                width: 18
                                height: 18
                                radius: 5
                                anchors.verticalCenter: parent.verticalCenter
                                color: dual.checked ? "#bd263c" : "#1c1a1d"
                                border.color: dual.visualFocus || dual.hovered ? "#f9f6f3" : "#80ffffff"
                                MacIcon { name: "check"; visible: dual.checked; color: "#ffffff"; size: 14; anchors.centerIn: parent }
                            }
                            contentItem: Text {
                                leftPadding: 26
                                text: dual.text
                                color: "#f9f6f3"
                                font.pixelSize: 14
                                verticalAlignment: Text.AlignVCenter
                            }
                        }
                    }
                }
            }
            Text {
                width: page.width
                topPadding: 12
                visible: !!repository.error
                text: repository.error
                textFormat: Text.PlainText
                color: "#ff5261"
                font.pixelSize: 13
                wrapMode: Text.WordWrap
                Accessible.role: Accessible.AlertMessage
            }
        }
    }
}
