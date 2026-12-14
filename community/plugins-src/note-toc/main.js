// Note Table of Contents: a markdown post-processor that inserts a collapsible contents list for notes with 4+ headings.
SecondBrain.definePlugin({
  activate(api) {
    api.markdown.addPostProcessor((el) => {
      const heads = [...el.querySelectorAll("h1,h2,h3")];
      if (heads.length < 4) return;
      const box = document.createElement("details");
      box.style.cssText = "background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 14px;margin:0 0 18px;font-size:13px";
      const sum = document.createElement("summary");
      sum.textContent = "Contents (" + heads.length + ")";
      sum.style.cssText = "cursor:pointer;color:var(--muted)";
      box.append(sum);
      for (const h of heads) {
        const a = document.createElement("div");
        a.textContent = h.textContent;
        a.style.cssText = "cursor:pointer;color:var(--text);padding:2px 0 2px " + (Number(h.tagName[1]) - 1) * 14 + "px";
        a.onclick = () => h.scrollIntoView({ block: "start", behavior: "smooth" });
        box.append(a);
      }
      el.prepend(box);
    });
  },
});
