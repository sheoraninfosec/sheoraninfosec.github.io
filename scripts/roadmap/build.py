#!/usr/bin/env python3
"""Build the AI Red Teaming roadmap into certifications.html.

Edit scripts/roadmap/roadmap.json, then run:
    python3 scripts/roadmap/build.py

Everything between <!-- roadmap:start --> and <!-- roadmap:end --> in
certifications.html is regenerated. Nothing else in the page is touched.
"""
import html
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / "scripts" / "roadmap" / "roadmap.json"
PAGE = ROOT / "certifications.html"
START, END = "<!-- roadmap:start -->", "<!-- roadmap:end -->"

e = lambda s: html.escape(s, quote=True)


def link(kind, label, url):
    return (f'<li><span class="rm-kind">{e(kind)}</span>'
            f'<a href="{e(url)}" target="_blank" rel="noopener">{e(label)}</a></li>')


def topic_article(stage, t):
    parts = [f'<article class="rm-topic" id="topic-{e(t["id"])}" data-stage="{e(stage["name"])}" hidden>',
             f'<h3>{e(t["name"])}</h3>',
             f'<p>{e(t["explain"])}</p>']
    if t.get("notes") or t.get("links"):
        parts.append('<div class="rm-notes"><p class="rm-box-title">My notes</p>')
        if t.get("notes"):
            parts.append(f'<p>{e(t["notes"])}</p>')
        if t.get("links"):
            parts.append('<ul>' + "".join(link(*l) for l in t["links"]) + '</ul>')
        parts.append('</div>')
    if t.get("resources"):
        parts.append('<div class="rm-res"><p class="rm-box-title">Free resources</p><ul>'
                     + "".join(link(*r) for r in t["resources"]) + '</ul></div>')
    parts.append('</article>')
    return "".join(parts)


def topic_button(t):
    return (f'<a class="rm-node" href="#{e(t["id"])}" data-topic="{e(t["id"])}">'
            f'<span class="rm-check" aria-hidden="true"></span>{e(t["name"])}</a>')


def build(d):
    total = sum(len(s["topics"]) for s in d["stages"])
    out = [START,
           '<section class="rm" aria-labelledby="rm-title">',
           '<div class="rm-head reveal">',
           '<p class="mono eyebrow">Learning</p>',
           '<h1 class="h2" id="rm-title">AI red teaming, <span class="muted">mapped out.</span></h1>',
           f'<p>{e(d["intro"])}</p>',
           f'<p class="rm-progress mono"><span data-rm-done>0</span> / {total} done'
           ' <button type="button" class="rm-reset" data-rm-reset hidden>reset</button></p>',
           '</div>',
           '<div class="rm-map">']
    for i, s in enumerate(d["stages"], 1):
        half = (len(s["topics"]) + 1) // 2
        left, right = s["topics"][:half], s["topics"][half:]
        out += [f'<div class="rm-stage" id="stage-{e(s["id"])}">',
                '<div class="rm-col rm-left">' + "".join(topic_button(t) for t in left) + '</div>',
                f'<div class="rm-spine"><div class="rm-stage-name"><span class="rm-num mono">{i:02d}</span>{e(s["name"])}</div>'
                f'<span class="rm-tag">{e(s["tag"])}</span></div>',
                '<div class="rm-col rm-right">' + "".join(topic_button(t) for t in right) + '</div>',
                '</div>']
    out.append('</div>')
    out.append('<p class="rm-foot">Written by me from public sources: OWASP, MITRE ATLAS, NIST, papers and tool docs linked in each topic.</p>')
    out.append('<div class="rm-store">' + "".join(topic_article(s, t) for s in d["stages"] for t in s["topics"]) + '</div>')
    out.append('</section>')
    out += ['<div class="rm-backdrop" data-rm-close hidden></div>',
            '<aside class="rm-panel" aria-label="Topic details" aria-hidden="true" tabindex="-1">',
            '<div class="rm-bar"><span class="rm-pill" data-rm-stage></span>',
            '<button type="button" class="rm-done-btn" data-rm-toggle aria-pressed="false"><span class="rm-check" aria-hidden="true"></span><span data-rm-toggle-label>Mark done</span></button>',
            '<button type="button" class="rm-x" data-rm-close aria-label="Close">&times;</button></div>',
            '<div class="rm-body" data-rm-body></div>',
            '<div class="rm-nav"><button type="button" class="btn" data-rm-prev>&larr; Previous</button>'
            '<button type="button" class="btn" data-rm-next>Next &rarr;</button></div>',
            '</aside>',
            END]
    return "\n".join(out)


def main():
    d = json.loads(DATA.read_text(encoding="utf-8"))
    page = PAGE.read_text(encoding="utf-8")
    a, b = page.index(START), page.index(END) + len(END)
    PAGE.write_text(page[:a] + build(d) + page[b:], encoding="utf-8")
    print("roadmap built:", sum(len(s["topics"]) for s in d["stages"]), "topics")


if __name__ == "__main__":
    main()
