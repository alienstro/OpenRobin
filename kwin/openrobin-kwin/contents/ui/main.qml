import QtQuick
import org.kde.kwin

// 1. Wayland clients cannot ask for always-on-top / no-taskbar / all-desktops; the compositor can.
//    So we tweak the overlay window (resourceClass "openrobin", caption "openrobin overlay").
// 2. Workspace.cursorPos is only readable from inside KWin, so we push it to openrobin.
//    callDBus() does not exist in KWin 6 QML scripts, so we use XMLHttpRequest to a localhost
//    endpoint. __PORT__ is substituted by openrobin when it installs a copy of this script.
Item {
    property point last: Qt.point(-1, -1)

    // Panel windows (text box, suggestion pills) are placed by openrobin: we ask for a
    // placement and apply it to the window with that caption.
    function place(p) {
        var ws = Workspace.windows
        for (var i = 0; i < ws.length; i++) {
            var w = ws[i]
            if (w.caption !== p.caption) continue
            w.keepAbove = true
            w.skipTaskbar = true
            w.skipPager = true
            w.skipSwitcher = true
            w.noBorder = true
            w.onAllDesktops = true
            w.frameGeometry = Qt.rect(p.x, p.y, p.width, p.height)
            if (p.activate) Workspace.activeWindow = w
            var done = new XMLHttpRequest()
            done.open("GET", "http://127.0.0.1:__PORT__/placed")
            done.send()
            return
        }
    }

    function tame(w) {
        if (!w || !w.caption || w.caption.indexOf("openrobin overlay") !== 0) return
        console.log("OR-QML taming", w.caption)
        w.keepAbove = true
        w.skipTaskbar = true
        w.skipPager = true
        w.skipSwitcher = true
        w.noBorder = true
        w.onAllDesktops = true
    }

    Component.onCompleted: {
        var ws = Workspace.windows
        console.log('OR-QML completed, windows:', ws.length)
        for (var i = 0; i < ws.length; i++) tame(ws[i])
    }

    Connections {
        target: Workspace
        function onWindowAdded(w) { tame(w) }
    }

    Timer {
        interval: 80
        repeat: true
        running: true
        onTriggered: {
            var xhr = new XMLHttpRequest()
            xhr.onreadystatechange = function() {
                if (xhr.readyState === 4 && xhr.status === 200) place(JSON.parse(xhr.responseText))
            }
            xhr.open("GET", "http://127.0.0.1:__PORT__/place")
            xhr.send()
        }
    }

    Timer {
        interval: 16
        repeat: true
        running: true
        onTriggered: {
            var p = Workspace.cursorPos
            if (p.x !== last.x || p.y !== last.y) {
                last = Qt.point(p.x, p.y)
                var xhr = new XMLHttpRequest()
                xhr.open("GET", "http://127.0.0.1:__PORT__/cursor?x=" + Math.round(p.x) + "&y=" + Math.round(p.y))
                xhr.send()
            }
        }
    }
}
