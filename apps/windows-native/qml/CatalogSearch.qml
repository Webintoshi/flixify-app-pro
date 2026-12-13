import QtQuick
import QtQuick.Controls

TextField {
    id: field
    property bool dark: false
    signal cleared
    implicitHeight: dark ? 38 : 32
    implicitWidth: 220
    font.pixelSize: 13
    leftPadding: 34
    rightPadding: text ? 33 : 10
    color: "#f9f6f3"
    selectionColor: "#bd263c"
    selectedTextColor: "white"
    placeholderTextColor: "#a19ca1"
    maximumLength: 256
    selectByMouse: true
    Accessible.name: placeholderText
    background: Rectangle {
        radius: field.dark ? 6 : 7
        color: field.dark ? "#100f11" : "#1c1a1d"
        border.color: field.activeFocus ? "#ff5261" : field.dark ? "transparent" : "#1fffffff"
    }
    MacIcon {
        anchors.left: parent.left
        anchors.leftMargin: 10
        anchors.verticalCenter: parent.verticalCenter
        name: "search"
        color: "#b8b1b6"
        size: 15
    }
    CatalogButton {
        anchors.right: parent.right
        anchors.rightMargin: 3
        anchors.verticalCenter: parent.verticalCenter
        visible: field.text.length > 0
        implicitHeight: 26
        label: "Aramayı temizle"
        glyph: "close"
        glyphSize: 13
        ink: "#b8b1b6"
        onClicked: {
            field.clear()
            field.cleared()
            field.forceActiveFocus()
        }
    }
}
