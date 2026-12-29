"use strict";

const form = document.getElementById("login-form");
const nameInput = document.getElementById("display-name");
const errorMessage = document.getElementById("login-error");

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const displayName = nameInput.value.trim();
  if (!displayName) {
    errorMessage.textContent = "Enter a username to continue.";
    errorMessage.hidden = false;
    nameInput.focus();
    return;
  }

  try {
    sessionStorage.setItem("volta-display-name", displayName);
  } catch (error) {
    console.error("Could not save the Volta display name for this session.", error);
    errorMessage.textContent = "Your browser blocked session storage. Allow it to save your display name and continue.";
    errorMessage.hidden = false;
    return;
  }

  window.location.assign("./");
});
