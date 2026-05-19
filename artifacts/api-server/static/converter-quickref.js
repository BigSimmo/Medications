(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("qrPrintBtn");
    if (btn) {
      btn.addEventListener("click", function () {
        window.print();
      });
    }
    var main = document.querySelector("main.qr");
    if (!main) return;

    var headings = Array.prototype.slice.call(main.querySelectorAll("h2"));
    if (headings.length) {
      var toc = document.createElement("nav");
      toc.className = "qr-toc";
      toc.setAttribute("aria-label", "Quick reference sections");
      toc.innerHTML = '<div class="qr-toc-title">Sections</div>';
      var list = document.createElement("div");
      list.className = "qr-toc-list";
      headings.forEach(function (heading, index) {
        if (!heading.id) heading.id = "section-" + index;
        var link = document.createElement("a");
        link.href = "#" + heading.id;
        link.textContent = heading.textContent || "Section";
        list.appendChild(link);
      });
      toc.appendChild(list);
      main.parentNode.insertBefore(toc, main);
    }

    Array.prototype.slice.call(main.querySelectorAll("pre")).forEach(function (pre) {
      var codeText = pre.textContent || "";
      var button = document.createElement("button");
      button.type = "button";
      button.className = "qr-copy";
      button.textContent = "Copy";
      button.setAttribute("aria-label", "Copy code block");
      button.addEventListener("click", function () {
        if (!navigator.clipboard || !navigator.clipboard.writeText) {
          button.textContent = "Unavailable";
          setTimeout(function () { button.textContent = "Copy"; }, 1200);
          return;
        }
        navigator.clipboard.writeText(codeText).then(function () {
          button.textContent = "Copied";
          setTimeout(function () { button.textContent = "Copy"; }, 1200);
        }).catch(function () {
          button.textContent = "Copy failed";
          setTimeout(function () { button.textContent = "Copy"; }, 1200);
        });
      });
      pre.appendChild(button);
    });
  });
})();
