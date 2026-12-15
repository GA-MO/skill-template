for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
  button.addEventListener("click", async () => {
    const target = document.getElementById(button.dataset["copy"] ?? "");
    if (target === null) return;
    const copied = await navigator.clipboard.writeText(target.textContent ?? "").then(
      () => true,
      () => false,
    );
    if (!copied) getSelection()?.selectAllChildren(target);
    button.textContent = copied ? "Copied" : "Selected";
    button.dataset["state"] = copied ? "done" : "failed";
    setTimeout(() => {
      button.textContent = "Copy";
      delete button.dataset["state"];
    }, 1600);
  });
}
