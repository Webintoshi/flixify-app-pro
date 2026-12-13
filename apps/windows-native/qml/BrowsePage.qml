import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: page
    objectName: "browsePage"
    signal inspect(var media)
    signal posterFocused(string key)

    readonly property string route: repository.route
    readonly property bool liveRoute: route === "live"
    readonly property bool searching: !!repository.query.trim()
    readonly property bool filtered: searching || !!repository.category || !!repository.country
    readonly property int revision: repository.browseRevision
    readonly property int total: repository.rowCount
    readonly property int matches: repository.matchCount
    readonly property int pages: Math.ceil(matches / 36)
    readonly property int number: Math.max(1, Math.min(requestedPage, pages))
    readonly property string resetKey: [repository.scope, route, repository.category, repository.country].join("|")
    readonly property bool grouped: route === "favorites" && !filtered
    readonly property bool archive: filtered || route !== "home" || (!features.length && !shelves.length)
    readonly property bool pageControls: archive && (pages > 1 || (liveRoute && matches > 0 && !searching))
    readonly property bool showDiscovery: !filtered && !liveRoute && !grouped && number === 1
    readonly property var rows: {
        revision
        return archive ? repository.pageItems(number) : []
    }
    readonly property var features: showDiscovery ? repository.heroes : []
    readonly property var shelves: showDiscovery ? repository.shelves.filter(s => s.id !== "continue-watching") : []
    readonly property var recent: showDiscovery ? repository.shelves.filter(s => s.id === "continue-watching") : []
    readonly property var favorites: {
        if (!grouped) return []
        const groups = [{id:"movie", title:"Filmler"}, {id:"series", title:"Diziler"},
                        {id:"live", title:"Canlı TV"}, {id:"episode", title:"Bölümler"}]
        return groups.map(g => ({ title: g.title, items: rows.filter(item => item.kind === g.id) }))
                     .filter(g => g.items.length > 0)
    }
    readonly property string routeTitle: ({
        home: "Ana Sayfa", live: "Canlı TV", movies: "Filmler", series: "Diziler",
        favorites: "Favoriler", search: "Arama"
    })[route] || "İçerikler"
    property int requestedPage: 1
    property int beforeSearch: 1
    property bool pendingReset: true
    property bool changingFilter: false
    property var offsets: ({})
    property string lastScope: ""

    function focusSearch() {
        search.forceActiveFocus()
        search.selectAll()
    }
    function notifyFocus(tile) {
        posterFocused(tile.media.kind + ":" + tile.media.id)
        if (!tile.activeFocus) return
        const pos = tile.mapToItem(view, 0, 0)
        if (pos.y < 0)
            view.contentY = Math.max(0, view.contentY + pos.y - 8)
        else if (pos.y + tile.height > view.height)
            view.contentY = Math.min(Math.max(0, view.contentHeight - view.height), view.contentY + pos.y + tile.height - view.height + 8)
    }
    function openOptions(item, anchor, position) {
        menu.media = item
        menu.popup(page, anchor.mapToItem(page, position.x, position.y))
    }
    function selectedTitle(values, id, fallback) {
        for (let i = 0; i < values.length; ++i)
            if (values[i].id === id) return values[i].title
        return fallback
    }
    function count(value) {
        return Number(value).toLocaleString(Qt.locale("tr_TR"), "f", 0)
    }
    function choose(value) {
        picker.close()
        if (value === (liveRoute && picker.countries ? repository.country : repository.category)) return
        updateQuery("")
        changingFilter = true
        if (liveRoute && picker.countries)
            repository.setCountry(value)
        else
            repository.setCategory(value)
    }
    function updateQuery(value) {
        if (value === repository.query) return
        if (!searching) beforeSearch = number
        requestedPage = value.trim() ? 1 : beforeSearch
        changingFilter = true
        repository.setQuery(value)
        resetPosition()
    }
    function selectPage(value) {
        if (value < 1 || value > pages || value === number) return
        requestedPage = value
        resetPosition()
    }
    function resetPosition() {
        pendingReset = true
        view.cancelFlick()
        view.contentY = 0
        settle.restart()
    }
    onResetKeyChanged: {
        if (lastScope !== repository.scope) {
            offsets = ({})
            lastScope = repository.scope
        }
        requestedPage = !filtered && offsets[route] ? offsets[route].number : 1
        beforeSearch = requestedPage
        picker.close()
        menu.close()
        resetPosition()
    }
    onRevisionChanged: {
        changingFilter = false
        if (pendingReset) settle.restart()
    }
    onVisibleChanged: if (visible) resetPosition()
    Timer {
        id: settle
        interval: 45
        onTriggered: {
            if (!page.visible || !repository.authenticated || repository.busy || page.changingFilter) return
            if (!page.filtered && page.offsets[page.route] && page.offsets[page.route].number === page.number)
                view.contentY = Math.min(page.offsets[page.route].y, Math.max(0, view.contentHeight - view.height))
            page.pendingReset = false
        }
    }
    Connections {
        target: repository
        function onStateChanged() {
            if (page.pendingReset) settle.restart()
            if (search.text !== repository.query) search.text = repository.query
        }
    }

    RowLayout {
        id: header
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.leftMargin: 26
        anchors.rightMargin: 26
        anchors.topMargin: 24
        spacing: 10
        Column {
            Layout.fillWidth: true
            spacing: 3
            Text {
                objectName: "routeHeading"
                text: page.routeTitle
                color: "#f9f6f3"
                font.pixelSize: 30
                font.weight: Font.DemiBold
                font.letterSpacing: -1.1
                Accessible.role: Accessible.Heading
            }
            Text {
                visible: page.route !== "home"
                text: page.count(page.total) + (page.liveRoute ? " kanal" : " içerik")
                font.pixelSize: 12
                color: "#b8b1b6"
            }
        }
        CatalogSearch {
            id: search
            objectName: "catalogSearch"
            Layout.minimumWidth: 140
            Layout.preferredWidth: Math.min(280, header.width * 0.34)
            placeholderText: page.liveRoute ? "Bu kategoride kanal ara" : repository.category ? "Bu kategoride ara" :
                ({ movies:"Filmlerde ara", series:"Dizilerde ara", favorites:"Favorilerde ara" })[page.route] || "Katalogda ara"
            onTextEdited: page.updateQuery(text)
            onAccepted: page.updateQuery(text)
            onCleared: page.updateQuery("")
            Keys.onEscapePressed: {
                clear()
                page.updateQuery("")
                focus = false
            }
        }
        CatalogButton {
            id: action
            objectName: "categoryAction"
            text: page.liveRoute ? page.selectedTitle(repository.countries, repository.country, "Ülkeler")
                                 : page.selectedTitle(repository.categories, repository.category, "Kategoriler")
            glyph: page.liveRoute ? "globe" : "sliders"
            glyphSize: 14
            trailingArrow: page.liveRoute
            typeSize: page.liveRoute ? 13 : 12
            ink: page.liveRoute ? "#ff5261" : "#f9f6f3"
            fill: page.liveRoute ? "transparent" : "#1c1a1d"
            Layout.maximumWidth: Math.min(220, header.width * 0.25)
            onClicked: picker.open()
        }
        CatalogButton {
            objectName: "refreshCatalog"
            glyph: "refresh"
            label: "İçerikleri yenile"
            ink: "#b8b1b6"
            enabled: !repository.busy
            onClicked: repository.refresh()
        }
    }

    Flickable {
        id: view
        objectName: "catalogGrid"
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: header.bottom
        anchors.bottom: parent.bottom
        anchors.topMargin: 6
        clip: true
        contentWidth: width
        contentHeight: body.implicitHeight
        flickableDirection: Flickable.VerticalFlick
        boundsBehavior: Flickable.StopAtBounds
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }
        onContentYChanged: {
            if (!page.pendingReset && !page.filtered && page.visible && page.matches && !page.changingFilter)
                page.offsets[page.route] = { number: page.number, y: Math.max(0, contentY) }
        }

        Column {
            id: body
            x: 26
            width: Math.max(1, view.width - 52)
            topPadding: 16
            bottomPadding: 40
            spacing: 20
            Rectangle {
                visible: !!repository.error
                width: body.width
                height: errorRow.implicitHeight + 24
                color: "#1c1a1d"
                radius: 8
                RowLayout {
                    id: errorRow
                    anchors.fill: parent
                    anchors.margins: 12
                    Text {
                        Layout.fillWidth: true
                        text: repository.error
                        textFormat: Text.PlainText
                        color: "#b8b1b6"
                        font.pixelSize: 13
                        wrapMode: Text.WordWrap
                    }
                    CatalogButton { text: "Tekrar dene"; onClicked: repository.refresh() }
                }
            }
            Repeater {
                model: page.recent
                delegate: BrowseShelf {
                    required property var modelData
                    width: body.width
                    browser: page
                    dataRow: modelData
                }
            }
            BrowseCategories {
                id: channels
                width: body.width
                visible: page.liveRoute && count > 0
                model: page.liveRoute ? repository.categories : []
                selection: repository.category
                onChoose: category => {
                    if (category === repository.category) return
                    page.updateQuery("")
                    page.changingFilter = true
                    repository.setCategory(category)
                }
            }
            Text {
                visible: page.searching && !page.changingFilter && page.matches > 0
                color: "#b8b1b6"
                text: page.count(page.matches) + " sonuç"
                font.pixelSize: 12
            }
            BrowsePager {
                width: body.width
                visible: page.pageControls && !page.changingFilter
                number: page.number
                pages: page.pages
                onChoose: value => page.selectPage(value)
            }
            BrowseGrid {
                width: body.width
                visible: page.archive && !page.grouped && !page.changingFilter
                browser: page
                entries: visible ? page.rows : []
            }
            Repeater {
                model: page.favorites
                delegate: Column {
                    required property var modelData
                    width: body.width
                    spacing: 12
                    Text {
                        text: parent.modelData.title
                        color: "#f9f6f3"
                        font.pixelSize: 21
                        font.weight: Font.DemiBold
                        Accessible.role: Accessible.Heading
                    }
                    BrowseGrid {
                        width: body.width
                        browser: page
                        entries: parent.modelData.items
                    }
                }
            }
            BrowsePager {
                width: body.width
                visible: page.archive && page.pages > 1 && !page.changingFilter
                pages: page.pages
                number: page.number
                onChoose: value => page.selectPage(value)
            }
            BrowseHero {
                width: body.width
                visible: items.length > 0
                items: page.features
                onInspect: value => page.inspect(value)
                onFocused: page.posterFocused(media.kind + ":" + media.id)
            }
            Repeater {
                model: page.shelves
                delegate: BrowseShelf {
                    required property var modelData
                    width: body.width
                    browser: page
                    dataRow: modelData
                }
            }
            Column {
                width: body.width
                visible: page.changingFilter || !page.matches
                readonly property bool waiting: page.changingFilter || repository.busy
                readonly property bool emptyList: page.grouped && !waiting
                spacing: 12
                topPadding: 58
                bottomPadding: 58
                BusyIndicator {
                    anchors.horizontalCenter: parent.horizontalCenter
                    running: parent.waiting && parent.visible
                    visible: running
                    width: 36
                    height: 36
                }
                MacIcon {
                    anchors.horizontalCenter: parent.horizontalCenter
                    visible: !parent.waiting
                    name: parent.emptyList ? "heart" : page.filtered ? "search" : "movie"
                    size: 28
                    color: "#b8b1b6"
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    text: parent.waiting ? (page.searching ? "Aranıyor…" : "İçerikler yükleniyor…") :
                          parent.emptyList ? "Listen henüz boş" : page.filtered ? "Sonuç bulunamadı" : "İçerik bulunamadı"
                    font.pixelSize: parent.waiting ? 15 : 23
                    font.weight: Font.DemiBold
                    color: "#f9f6f3"
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: Math.min(parent.width, 380)
                    visible: !parent.waiting
                    text: parent.emptyList ? "Film, dizi veya kanaldaki kalbe tıkladığında burada görünür." :
                          page.filtered ? "Başka bir arama veya kategori deneyebilirsin." : "Kataloğu yeniden yüklemeyi deneyebilirsin."
                    font.pixelSize: 13
                    color: "#b8b1b6"
                    horizontalAlignment: Text.AlignHCenter
                    wrapMode: Text.WordWrap
                }
            }
        }
    }
    CatalogPicker {
        id: picker
        trigger: action
        countries: page.liveRoute
        rows: countries ? repository.countries : repository.categories
        total: page.total
        selection: countries ? repository.country : repository.category
        onChoose: value => page.choose(value)
    }
    CatalogActions { id: menu; onInspect: value => page.inspect(value) }
}
