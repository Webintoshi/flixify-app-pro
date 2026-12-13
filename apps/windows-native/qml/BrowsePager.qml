import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

RowLayout {
    id: pager
    property int number: 1
    property int pages: 1
    signal choose(int requested)
    spacing: 12
    onNumberChanged: jump.clear()
    Text {
        Layout.fillWidth: true
        text: "Sayfa " + pager.number + " / " + pager.pages
        color: "#f9f6f3"
        font.pixelSize: 13
        font.weight: Font.Medium
    }
    TextField {
        id: jump
        visible: pager.pages > 2
        Layout.preferredWidth: 84
        Layout.preferredHeight: 26
        padding: 5
        placeholderText: "Sayfaya git"
        font.pixelSize: 12
        color: "#f9f6f3"
        placeholderTextColor: "#aaa4a9"
        Accessible.name: "Sayfa numarası"
        horizontalAlignment: Text.AlignHCenter
        maximumLength: String(pager.pages).length
        inputMethodHints: Qt.ImhDigitsOnly
        validator: RegularExpressionValidator { regularExpression: /[0-9]+/ }
        selectByMouse: true
        onAccepted: {
            const value = Number(text)
            if (value >= 1 && value <= pager.pages)
                pager.choose(value)
            clear()
        }
        Keys.onEscapePressed: clear()
        background: Rectangle {
            radius: 6
            color: "#202023"
            border.color: jump.activeFocus ? "#ff5261" : "transparent"
        }
    }
    CatalogButton {
        objectName: "pageBack"
        text: "Önceki"
        glyph: "prev"
        glyphSize: 13
        ink: "#ff5261"
        fill: "#1b1215"
        typeWeight: Font.Normal
        implicitHeight: 26
        horizontalPadding: 10
        enabled: pager.number > 1
        onClicked: pager.choose(pager.number - 1)
    }
    CatalogButton {
        objectName: "pageNext"
        text: "Sonraki"
        glyph: "next"
        glyphSize: 13
        ink: "#ff5261"
        fill: "#1b1215"
        typeWeight: Font.Normal
        implicitHeight: 26
        horizontalPadding: 10
        enabled: pager.number < pager.pages
        onClicked: pager.choose(pager.number + 1)
    }
}
