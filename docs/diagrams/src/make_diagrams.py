"""Generate the three diagrams for 「App Service で受ける HTTPS を PQ 化するサンプル」.

Usage: python docs/diagrams/src/make_diagrams.py
Writes 01-scope.png, 02-decision.png, 03-handshake.png to the parent folder of src/ (docs/diagrams/).
"""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Polygon, FancyArrowPatch, Rectangle

plt.rcParams["font.family"] = ["Noto Sans CJK JP", "Hiragino Sans", "YuGothic"]

BLUE = "#0078D4"
GREEN = "#107C10"
ORANGE = "#D83B01"
GRAY = "#605E5C"
TEXT = "#201F1E"
LBLUE = "#EAF3FB"
LGREEN = "#EEF6EC"
LORANGE = "#FDF0EA"
LGRAY = "#F3F2F1"

OUT = Path(__file__).resolve().parent.parent
DPI = 100


def canvas(w, h):
    fig = plt.figure(figsize=(w / DPI, h / DPI), dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, w)
    ax.set_ylim(h, 0)  # y grows downward (pixel coordinates)
    ax.axis("off")
    fig.patch.set_facecolor("white")
    return fig, ax


def txt(ax, x, y, s, size=12, color=TEXT, weight="normal", ha="center", va="center", z=5, **kw):
    ax.text(x, y, s, fontsize=size, color=color, fontweight=weight, ha=ha, va=va, zorder=z, **kw)


def box(ax, x, y, w, h, edge, fill="white", lw=2.0, ls="-", r=14, z=2):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle=f"round,pad=0,rounding_size={r}",
                                linewidth=lw, edgecolor=edge, facecolor=fill, linestyle=ls, zorder=z))


def lines(ax, x, y, items, gap=26, **kw):
    """items: list of (text, size, color, weight)."""
    for i, (s, size, color, weight) in enumerate(items):
        txt(ax, x, y + i * gap, s, size=size, color=color, weight=weight, **kw)


def arrow(ax, x1, y1, x2, y2, color, lw=2.0, ls="-", head=18, z=4):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle=f"-|>,head_length={head/10},head_width={head/18}",
                                 mutation_scale=10, color=color, linewidth=lw, linestyle=ls, zorder=z,
                                 shrinkA=0, shrinkB=0))


def seg(ax, pts, color, lw=2.0, ls="-", z=3):
    xs, ys = zip(*pts)
    ax.plot(xs, ys, color=color, lw=lw, ls=ls, zorder=z, solid_capstyle="butt")


def diamond(ax, cx, cy, w, h, edge=TEXT, fill="white", lw=2.0):
    ax.add_patch(Polygon([(cx, cy - h / 2), (cx + w / 2, cy), (cx, cy + h / 2), (cx - w / 2, cy)],
                         closed=True, edgecolor=edge, facecolor=fill, linewidth=lw, zorder=2,
                         joinstyle="round"))


def title(ax, s):
    txt(ax, 40, 48, s, size=22, weight="bold", ha="left")


def footnote(ax, h, s):
    txt(ax, 40, h - 28, s, size=10, color=GRAY, ha="left")


def save(fig, name):
    fig.savefig(OUT / name, dpi=DPI, facecolor="white")
    plt.close(fig)


# ---------------------------------------------------------------- Diagram 1
def diagram1():
    W, H = 1600, 900
    fig, ax = canvas(W, H)
    title(ax, "App Service 直結時の PQ 化の範囲")

    # bands (drawn first, behind)
    box(ax, 30, 720, 730, 60, edge=ORANGE, fill=LORANGE, lw=1.2, r=10, z=1)
    txt(ax, 395, 750, "インターネット区間 = harvest now, decrypt later の主な対象", size=13, color=TEXT)
    box(ax, 1160, 720, 410, 60, edge=GRAY, fill=LGRAY, lw=1.2, ls="--", r=10, z=1)
    txt(ax, 1365, 750, "Azure 内部", size=13, color=GRAY)

    # clients
    cx, cw, ch = 40, 320, 200
    box(ax, cx, 150, cw, ch, edge=GREEN, fill=LGREEN, lw=3)
    lines(ax, cx + cw / 2, 205, [("管理下のクライアント", 15, GREEN, "bold"),
                                ("Go 1.26+ / OpenSSL 3.5+", 11.5, TEXT, "normal"),
                                ("Python 3.15+", 11.5, TEXT, "normal"),
                                ("Windows（ハイブリッド有効化済み）", 11.5, TEXT, "normal")], gap=31)
    box(ax, cx, 450, cw, ch, edge=ORANGE, fill=LORANGE, lw=3)
    lines(ax, cx + cw / 2, 505, [("非対応のクライアント", 15, ORANGE, "bold"),
                                ("TLS 1.2 のみ / OpenSSL 3.4 以前", 11.5, TEXT, "normal"),
                                ("既定設定の Windows Schannel など", 11.5, TEXT, "normal")], gap=38)

    # front end
    fx, fy, fw, fh = 790, 150, 370, 500
    box(ax, fx, fy, fw, fh, edge=BLUE, fill=LBLUE, lw=3)
    box(ax, fx, fy, fw, 62, edge=BLUE, fill=BLUE, lw=3)
    ax.add_patch(Rectangle((fx + 1.5, fy + 40), fw - 3, 22, facecolor=BLUE, edgecolor="none", zorder=2))
    txt(ax, fx + fw / 2, fy + 31, "App Service フロントエンド", size=16, color="white", weight="bold")
    mx = fx + fw / 2
    txt(ax, mx, 260, "TLS を終端", size=14, weight="bold")
    lines(ax, mx, 320, [("<app>.azurewebsites.net /", 12, TEXT, "normal"),
                        ("<app>.scm.azurewebsites.net /", 12, TEXT, "normal"),
                        ("カスタムドメイン", 12, TEXT, "normal")], gap=28)
    ax.plot([fx + 30, fx + fw - 30], [440, 440], color=BLUE, lw=1, alpha=0.5, zorder=3)
    txt(ax, mx, 485, "X25519MLKEM768 は自動でネゴシエート", size=12.5, color=GREEN, weight="bold")
    txt(ax, mx, 550, "ハイブリッドを必須にする設定はない", size=13, color=ORANGE, weight="bold")

    # worker
    wx, wy, ww, wh = 1420, 300, 150, 200
    box(ax, wx, wy, ww, wh, edge=BLUE, fill=LBLUE, lw=3)
    txt(ax, wx + ww / 2, wy + wh / 2, "ワーカー\n（アプリ）", size=15, color=BLUE, weight="bold", linespacing=1.5)

    # arrows
    ay = 250
    arrow(ax, cx + cw, ay, fx, ay, GREEN, lw=5, head=26)
    txt(ax, (cx + cw + fx - 26) / 2, ay - 22, "TLS 1.3 + X25519MLKEM768（ハイブリッド）", size=11, color=GREEN, weight="bold")
    txt(ax, (cx + cw + fx - 26) / 2, ay + 24, "PQ 化される（HNDL 対策）", size=11.5, color=GREEN)
    by = 550
    arrow(ax, cx + cw, by, fx, by, ORANGE, lw=5, head=26)
    txt(ax, (cx + cw + fx - 26) / 2, by - 22, "TLS 1.3 + X25519 など（古典）", size=11.5, color=ORANGE, weight="bold")
    txt(ax, (cx + cw + fx - 26) / 2, by + 24, "拒否できない（最小 TLS 1.3 なら TLS 1.2 だけは拒否）", size=10, color=ORANGE)
    wy0 = 400
    arrow(ax, fx + fw, wy0, wx, wy0, GRAY, lw=2.5, ls="--", head=20)
    txt(ax, (fx + fw + wx - 20) / 2, wy0 - 22, "エンドツーエンド TLS（別の接続）", size=10, color=GRAY)
    txt(ax, (fx + fw + wx - 20) / 2, wy0 + 24, "PQ 化の対象外", size=10, color=GRAY)

    footnote(ax, H, "出典: Azure App Service ブログ（2026-11-09）, Microsoft Learn『What is TLS/SSL in Azure App Service?』")
    save(fig, "01-scope.png")


# ---------------------------------------------------------------- Diagram 2
def diagram2():
    W, H = 1600, 900
    fig, ax = canvas(W, H)
    title(ax, "構成の選び方：TLS を終端するのはどこか")

    ox = 70  # shift of the App Service subtree (keeps the canvas balanced)

    # start
    sx, sy, sw, sh = 1290, 145, 340, 96
    diamond(ax, sx, sy, sw, sh)
    txt(ax, sx, sy, "TLS を終端しているのは？", size=14, weight="bold")

    # start -> App Service (left)
    q2x, q2y, q2w, q2h = 420 + ox, 300, 430, 104
    seg(ax, [(sx - sw / 2, sy), (q2x, sy)], TEXT)
    arrow(ax, q2x, sy, q2x, q2y - q2h / 2, TEXT)
    txt(ax, (sx - sw / 2 + q2x) / 2, sy - 18, "App Service（直結）", size=12.5, weight="bold", color=BLUE)
    # start -> Front Door (down)
    fd_w, fd_h = 340, 230
    fd_x, fd_y = sx - fd_w / 2, 300
    arrow(ax, sx, sy + sh / 2, sx, fd_y, TEXT)
    txt(ax, sx + 12, (sy + sh / 2 + fd_y) / 2, "Front Door", size=12.5, weight="bold", ha="left", color=BLUE)

    # Q2
    diamond(ax, q2x, q2y, q2w, q2h)
    txt(ax, q2x, q2y, "PQ を『必須』にする必要がある？", size=13, weight="bold")
    # Q2 no -> box A
    ax_, ay_, aw_, ah_ = 30 + ox, 570, 270, 110
    seg(ax, [(q2x - q2w / 2, q2y), (ax_ + aw_ / 2, q2y)], TEXT)
    arrow(ax, ax_ + aw_ / 2, q2y, ax_ + aw_ / 2, ay_, TEXT)
    txt(ax, ax_ + aw_ / 2 + 12, 420, "いいえ", size=12.5, weight="bold", ha="left")
    box(ax, ax_, ay_, aw_, ah_, edge=GREEN, fill=LGREEN, lw=2.5)
    lines(ax, ax_ + aw_ / 2, ay_ + 38, [("App Service のまま", 14, GREEN, "bold"),
                                        ("対応クライアントは自動で PQ 化", 11.5, TEXT, "normal")], gap=36)
    # Q2 yes -> Q3
    q3x, q3y, q3w, q3h = 420 + ox, 455, 400, 104
    arrow(ax, q2x, q2y + q2h / 2, q3x, q3y - q3h / 2, TEXT)
    txt(ax, q2x + 24, (q2y + q2h / 2 + q3y - q3h / 2) / 2, "はい", size=12.5, weight="bold", ha="left")
    diamond(ax, q3x, q3y, q3w, q3h)
    txt(ax, q3x, q3y, "クライアントを自社で管理できる？", size=13, weight="bold")
    # Q3 yes -> box C (emphasized)
    cbx, cby, cbw, cbh = 305 + ox, 600, 330, 120
    arrow(ax, q3x, q3y + q3h / 2, q3x, cby, TEXT)
    txt(ax, q3x + 24, (q3y + q3h / 2 + cby) / 2, "はい", size=12.5, weight="bold", ha="left")
    box(ax, cbx, cby, cbw, cbh, edge=GREEN, fill=LGREEN, lw=4.5)
    lines(ax, cbx + cbw / 2, cby + 45, [("クライアント側で X25519MLKEM768", 12, GREEN, "bold"),
                                        ("だけを提示", 12.5, GREEN, "bold"),
                                        ("（このサンプル）", 12, TEXT, "bold")], gap=30)
    # Q3 no -> box D
    dbx, dby, dbw, dbh = 660 + ox, 600, 265, 120
    seg(ax, [(q3x + q3w / 2, q3y), (dbx + dbw / 2, q3y)], TEXT)
    arrow(ax, dbx + dbw / 2, q3y, dbx + dbw / 2, dby, TEXT)
    txt(ax, (q3x + q3w / 2 + dbx + dbw / 2) / 2, q3y - 18, "いいえ", size=12.5, weight="bold")
    box(ax, dbx, dby, dbw, dbh, edge=BLUE, fill=LBLUE, lw=2.5)
    lines(ax, dbx + dbw / 2, dby + 45, [("サーバー側の必須化は", 12.5, BLUE, "bold"),
                                        ("本ラボの対象外", 12.5, BLUE, "bold"),
                                        ("別の構成として検討", 11.5, TEXT, "normal")], gap=30)

    # FD box
    fdcx = fd_x + fd_w / 2
    box(ax, fd_x, fd_y, fd_w, fd_h, edge=BLUE, fill=LBLUE, lw=2.5)
    lines(ax, fdcx, fd_y + 50, [("本ラボの対象外", 12, BLUE, "bold"),
                                ("App Service 直結を使用", 12, BLUE, "bold")], gap=28)
    lines(ax, fdcx, fd_y + 150, [("前段で TLS を終端する場合は", 11.5, TEXT, "normal"),
                                 ("接続ごとの評価が必要", 11.5, TEXT, "normal")], gap=27)

    footnote(ax, H, "出典: Azure App Service ブログ（2026-11-09）, Microsoft Learn『What is TLS/SSL in Azure App Service?』")
    save(fig, "02-decision.png")


# ---------------------------------------------------------------- Diagram 3
def diagram3():
    W, H = 1600, 1200
    fig, ax = canvas(W, H)
    title(ax, "ハイブリッド鍵交換のハンドシェイクと HelloRetryRequest")

    CX, SX = 330, 1030
    MX = (CX + SX) / 2
    top, bottom = 145, 990
    # lifeline headers
    box(ax, CX - 130, 85, 260, 56, edge=TEXT, fill=LGRAY, lw=2)
    txt(ax, CX, 113, "クライアント", size=15, weight="bold")
    box(ax, SX - 150, 85, 300, 56, edge=BLUE, fill=BLUE, lw=2)
    txt(ax, SX, 113, "App Service フロントエンド", size=15, weight="bold", color="white")
    for x in (CX, SX):
        ax.plot([x, x], [top, bottom], color=GRAY, lw=1.8, ls="--", zorder=3)

    def msg(y, direction, color, label, subs=(), lsize=13):
        x1, x2 = (CX, SX) if direction == "c2s" else (SX, CX)
        arrow(ax, x1, y, x2, y, color, lw=3, head=22, z=4)
        txt(ax, MX, y - 18, label, size=lsize, color=color, weight="bold")
        for i, s in enumerate(subs):
            txt(ax, MX, y + 20 + i * 22, s, size=10.5, color=TEXT)

    # Section A
    txt(ax, 40, 180, "A. 推奨：初回の ClientHello からハイブリッドの key_share を送る", size=15, weight="bold", ha="left", color=GREEN,
        bbox=dict(facecolor="white", edgecolor="none", pad=4), z=6)
    msg(240, "c2s", GREEN, "ClientHello",
        ["supported_groups: X25519MLKEM768, X25519",
         "key_share: X25519MLKEM768, X25519"])
    txt(ax, CX - 20, 240, "1", size=12, weight="bold", color=GREEN, ha="right")
    msg(345, "s2c", GREEN, "ServerHello", ["key_share: X25519MLKEM768"])
    txt(ax, CX - 20, 345, "2", size=12, weight="bold", color=GREEN, ha="right")
    msg(430, "s2c", BLUE, "EncryptedExtensions / Certificate / CertificateVerify / Finished", lsize=12)
    txt(ax, CX - 20, 430, "3", size=12, weight="bold", color=BLUE, ha="right")
    msg(490, "c2s", BLUE, "Finished")
    txt(ax, CX - 20, 490, "4", size=12, weight="bold", color=BLUE, ha="right")
    # side note
    box(ax, 1080, 395, 490, 120, edge=GRAY, fill=LGRAY, lw=1.3, r=10)
    lines(ax, 1100, 425, [("CertificateVerify = ハンドシェイク全体への署名", 11, TEXT, "normal"),
                          ("Finished = ハンドシェイク全体への MAC", 11, TEXT, "normal"),
                          ("途中で ClientHello を書き換えると検証に失敗して中断", 11, TEXT, "bold")],
          gap=30, ha="left")
    ax.plot([1050, 1080], [460, 455], color=GRAY, lw=1.2, zorder=3)

    # divider
    ax.plot([30, W - 30], [540, 540], color=GRAY, lw=1.5, zorder=3)

    # Section B
    txt(ax, 40, 575, "B. key_share を古典だけで送った場合（サーバーのポリシー次第で 2 通り）", size=15, weight="bold", ha="left", color=ORANGE,
        bbox=dict(facecolor="white", edgecolor="none", pad=4), z=6)
    msg(635, "c2s", ORANGE, "ClientHello",
        ["supported_groups: X25519MLKEM768, X25519", "key_share: X25519 のみ"])
    txt(ax, CX - 20, 635, "1", size=12, weight="bold", color=ORANGE, ha="right")

    # B-1
    box(ax, 40, 715, 1530, 150, edge=GREEN, fill=LGREEN, lw=1.5, r=10, z=1)
    txt(ax, 60, 740, "B-1", size=15, weight="bold", color=GREEN, ha="left")
    msg(775, "s2c", GREEN, "HelloRetryRequest（selected_group: X25519MLKEM768）", lsize=12.5)
    msg(840, "c2s", GREEN, "ClientHello（key_share: X25519MLKEM768）", lsize=12.5)
    txt(ax, 1060, 808, "→ ハイブリッドで確立（1 往復増える）", size=13.5, weight="bold", color=GREEN, ha="left")

    # B-2
    box(ax, 40, 880, 1530, 100, edge=ORANGE, fill=LORANGE, lw=1.5, r=10, z=1)
    txt(ax, 60, 905, "B-2", size=15, weight="bold", color=ORANGE, ha="left")
    msg(945, "s2c", ORANGE, "ServerHello（key_share: X25519）", lsize=12.5)
    txt(ax, 1060, 935, "→ 古典で確立（エラーにならない）", size=13.5, weight="bold", color=ORANGE, ha="left")

    # bottom note
    box(ax, 40, 1020, 1530, 80, edge=TEXT, fill="white", lw=1.5, r=10)
    lines(ax, 805, 1045, [("どちらになるかはサーバー側の選択次第。", 13, TEXT, "bold"),
                          ("クライアントは初回からハイブリッドの key_share を送り、失敗時に古典だけで再試行しない", 13, TEXT, "bold")],
          gap=30)

    footnote(ax, H, "出典: RFC 8446（TLS 1.3）, OpenSSL 3.5 SSL_CTX_set1_groups_list。App Service 実測ではない")
    save(fig, "03-handshake.png")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    diagram1()
    diagram2()
    diagram3()
    print(f"wrote 3 PNGs to {OUT}")
