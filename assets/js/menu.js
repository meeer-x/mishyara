const button = document.querySelector(".menu-toggle");
button?.addEventListener("click", () => {
  const expanded = button.getAttribute("aria-expanded") === "true";
  button.setAttribute("aria-expanded", String(!expanded));
  button.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
  document.querySelector("#site-navigation").classList.toggle("open", !expanded);
});
