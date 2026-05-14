(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("qrPrintBtn");
    if (btn) {
      btn.addEventListener("click", function () {
        window.print();
      });
    }
  });
})();
