import QtQuick
import QtQuick.Controls

ComboBox {
    id: selector
    implicitHeight: 34
    implicitWidth: Math.max(120, label.implicitWidth + 46)
    leftPadding: 12
    rightPadding: 34
    hoverEnabled: true
    font.pixelSize: 13
    palette.window: "#1c1a1d"
    palette.base: "#1c1a1d"
    palette.button: "#282529"
    palette.buttonText: "#f9f6f3"
    palette.text: "#f9f6f3"
    palette.highlight: "#bd263c"
    palette.highlightedText: "white"
    background: Rectangle {
        radius: 7
        color: selector.hovered ? "#363237" : "#282529"
        border.color: selector.visualFocus ? "#ff5261" : "#1fffffff"
    }
    contentItem: Text {
        id: label
        text: selector.displayText
        color: selector.enabled ? "#f9f6f3" : "#b8b1b6"
        font: selector.font
        verticalAlignment: Text.AlignVCenter
        elide: Text.ElideRight
        textFormat: Text.PlainText
    }
    indicator: MacIcon {
        objectName: "selectIndicator"
        x: selector.width - width - 12
        y: (selector.height - height) / 2
        size: 13
        name: "chevron-down"
        property color stroke: selector.enabled ? "#b8b1b6" : "#807780"
        color: stroke
    }
}
