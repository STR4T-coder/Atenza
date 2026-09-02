// Auto-hide flash messages after 5 seconds
document.addEventListener("DOMContentLoaded", function () {
  const flashMessages = document.querySelectorAll(".flash-message");
  flashMessages.forEach(function (msg) {
    setTimeout(function () {
      msg.style.opacity = "0";
      msg.style.transition = "opacity 0.5s, transform 0.5s";
      msg.style.transform = "translateY(-6px)";
      setTimeout(function () {
        if (msg.parentNode) msg.remove();
      }, 500);
    }, 5000);
  });
});

// Password confirmation validation
document.addEventListener("DOMContentLoaded", function () {
  document.querySelectorAll("form").forEach(function (form) {
    const passwordField = form.querySelector("#password, #new_password");
    const confirmField = form.querySelector("#confirm_password");
    if (passwordField && confirmField) {
      form.addEventListener("submit", function (e) {
        if (passwordField.value !== confirmField.value) {
          e.preventDefault();
          alert("Passwords do not match!");
          confirmField.focus();
        }
      });
    }
  });
});

// Lightweight focus trap for modals with .open
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal.open").forEach(function (m) {
      m.classList.remove("open");
      m.style.display = "none";
      m.setAttribute("aria-hidden", "true");
      document.body.style.overflow = "";
    });
  }
});
