/* <rehearse-widget session-url="https://.../embed/ID?t=..." label="Start your interview"></rehearse-widget>
 * Opens the candidate's interview in a window and tells your page when it ends.
 * Listen with: el.addEventListener("rehearse:completed", () => ...) */
(function () {
  if (customElements.get("rehearse-widget")) return;
  var origin = "";
  try {
    origin = new URL(document.currentScript.src).origin;
  } catch (e) {
    return;
  }
  var STYLE =
    ":host{display:inline-block}button{font:600 15px/1 system-ui,sans-serif;padding:14px 22px;border:0;border-radius:999px;background:#7fbfa8;color:#0f1115;cursor:pointer}" +
    "button:hover{background:#94cdb9}button:focus-visible{outline:2px solid #eceae4;outline-offset:2px}button[disabled]{opacity:.5;cursor:default}" +
    "p{margin:10px 0 0;font:14px/1.4 system-ui,sans-serif;color:#b8b6ae}";

  function RehearseWidget() {
    return Reflect.construct(HTMLElement, [], RehearseWidget);
  }
  RehearseWidget.prototype = Object.create(HTMLElement.prototype);
  RehearseWidget.prototype.constructor = RehearseWidget;

  RehearseWidget.prototype.connectedCallback = function () {
    var self = this;
    var root = this.attachShadow ? this.shadowRoot || this.attachShadow({ mode: "open" }) : this;
    root.innerHTML = "<style>" + STYLE + "</style><button type='button'></button><p hidden></p>";
    this._button = root.querySelector("button");
    this._note = root.querySelector("p");
    this._button.textContent = this.getAttribute("label") || "Start your interview";
    this._button.addEventListener("click", function () {
      self._open();
    });
    this._onMessage = function (e) {
      if (e.origin !== origin || !e.data || e.data.source !== "rehearse" || e.data.type !== "completed") return;
      if (!self._win || e.source !== self._win) return;
      self._button.disabled = true;
      self._button.textContent = "Interview complete";
      self.dispatchEvent(new CustomEvent("rehearse:completed", { bubbles: true, composed: true }));
    };
    window.addEventListener("message", this._onMessage);
  };

  RehearseWidget.prototype.disconnectedCallback = function () {
    window.removeEventListener("message", this._onMessage);
  };

  RehearseWidget.prototype._say = function (text) {
    this._note.hidden = !text;
    this._note.textContent = text || "";
  };

  RehearseWidget.prototype._open = function () {
    var url;
    try {
      url = new URL(this.getAttribute("session-url") || "");
    } catch (e) {
      return this._say("This interview link is missing.");
    }
    // Only ever open this script's own site, and only an interview link.
    if (url.origin !== origin || url.pathname.indexOf("/embed/") !== 0) return this._say("This interview link is not valid.");
    this._win = window.open(url.toString(), "rehearse-interview", "popup=yes,width=520,height=820");
    if (!this._win) return this._say("Allow pop-ups for this page, then try again.");
    this._say("");
  };

  RehearseWidget.prototype.constructor = RehearseWidget;
  Object.setPrototypeOf(RehearseWidget, HTMLElement);
  customElements.define("rehearse-widget", RehearseWidget);
})();
