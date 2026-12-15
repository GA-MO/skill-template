for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  button.addEventListener("click", async () => {
    const target = document.getElementById(button.dataset["copy"] ?? "");
    if (target === null) return;
    await navigator.clipboard.writeText(target.textContent ?? "");
    button.textContent = "Copied";
    button.dataset["state"] = "done";
    setTimeout(() => {
      button.textContent = "Copy";
      delete button.dataset["state"];
    }, 1600);
  });
}
