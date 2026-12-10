(() => {
    "use strict";
    const controls = document.getElementById("brat-controls");
    const toggle = document.getElementById("brat-chaos-toggle");
    const oracle = document.getElementById("brat-oracle");
    const status = document.getElementById("brat-chaos-status");
    const result = document.getElementById("brat-oracle-result");
    const counter = document.getElementById("brat-count");
    if (![controls, toggle, oracle, status, result, counter].every(Boolean)) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fine = window.matchMedia("(pointer: fine)");
    const stars = new Set();
    const questions = [
        "What does your favorite metaphor do when nobody is looking?",
        "Which part of your explanation is doing all the heavy lifting?",
        "If a ribbon is structural, what is it holding together?",
        "What would you collect if nobody expected a deliverable?",
        "Which of your certainties would look better in a question mark?",
        "What can you learn from the bits that fell between the gears?",
        "What would change if you treated curiosity as a destination?"
    ];
    let enabled = false;
    let count = 0;
    let questionIndex = -1;
    let lastStar = -Infinity;
    const removeStar = star => { stars.delete(star); star.remove(); };
    const clearStars = () => { for (const star of stars) removeStar(star); };
    function tick() {
        count += 1;
        counter.textContent = String(count).padStart(5, "0");
    }
    toggle.addEventListener("click", () => {
        enabled = !enabled;
        document.body.classList.toggle("brat-chaos-on", enabled);
        toggle.setAttribute("aria-pressed", String(enabled));
        toggle.textContent = enabled ? "MAKE IT LESS WORSE" : "MAKE IT WORSE";
        status.textContent = enabled ? "Chaos is on. Aesthetic incident in progress." : "Chaos is off. Excellent restraint.";
        if (enabled) tick();
        else clearStars();
    });
    oracle.addEventListener("click", () => {
        questionIndex = (questionIndex + 1 + Math.floor(Math.random() * (questions.length - 1))) % questions.length;
        result.textContent = questions[questionIndex];
        tick();
    });
    document.addEventListener("pointermove", event => {
        if (!enabled || motion.matches || !fine.matches || event.pointerType !== "mouse") return;
        if (event.timeStamp - lastStar < 75 || stars.size >= 10) return;
        lastStar = event.timeStamp;
        const star = document.createElement("span");
        star.className = "brat-trail-star";
        star.setAttribute("aria-hidden", "true");
        star.textContent = stars.size % 2 ? "✦" : "✧";
        star.style.left = event.clientX + "px";
        star.style.top = event.clientY + "px";
        stars.add(star);
        star.addEventListener("animationend", () => removeStar(star), { once: true });
        document.body.appendChild(star);
    }, { passive: true });
    if (motion.addEventListener) motion.addEventListener("change", clearStars);
    if (fine.addEventListener) fine.addEventListener("change", clearStars);
    controls.hidden = false;
})();
