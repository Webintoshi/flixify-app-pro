import QtQuick
import QtQuick.Controls

// The artwork follows the same split, bottom fade and margins as LoginView on macOS.
Rectangle {
    id: frame
    color: "#100f11"
    property alias form: formLoader.sourceComponent
    property real maxFormWidth: 374

    Rectangle {
        id: artwork
        width: Math.max(0, Math.min(parent.width * 0.53, parent.width - 450))
        height: parent.height
        color: "#1c1a1d"
        clip: true

        Image {
            source: frame.visible ? "qrc:/brand/access-cinema.png" : ""
            anchors.fill: parent
            fillMode: Image.PreserveAspectCrop
            Accessible.ignored: true
        }
        Rectangle {
            anchors.fill: parent
            gradient: Gradient {
                GradientStop { position: 0.52; color: "#00000000" }
                GradientStop { position: 1.0; color: "#c4000000" }
            }
        }
        Image {
            source: "qrc:/brand/flixify-logo.png"
            width: 165
            height: width * 0.27
            anchors.left: parent.left
            anchors.bottom: parent.bottom
            anchors.margins: 34
            fillMode: Image.PreserveAspectFit
            Accessible.role: Accessible.Graphic
            Accessible.name: "Flixify Pro"
        }
    }

    ScrollView {
        id: scroller
        anchors.left: artwork.right
        anchors.top: parent.top
        anchors.bottom: parent.bottom
        anchors.right: parent.right
        clip: true
        contentWidth: availableWidth
        contentHeight: Math.max(frame.height, formLoader.implicitHeight + 64)
        ScrollBar.horizontal.policy: ScrollBar.AlwaysOff

        Loader {
            id: formLoader
            x: Math.round((scroller.availableWidth - width) / 2)
            y: Math.max(32, Math.round((scroller.availableHeight - height) / 2))
            width: Math.max(0, Math.min(frame.maxFormWidth, scroller.availableWidth - 64))
        }
    }
}
