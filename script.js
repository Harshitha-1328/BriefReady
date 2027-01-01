
const requestInput = document.getElementById("projectRequest");
const analyzeBtn = document.getElementById("analyzeBtn");
const results = document.getElementById("results");
const errorMessage = document.getElementById("errorMessage");

let originalAnalysis = null;
let originalRequest = "";
let clarificationAnswers = {};
let originalQuestions = [];
let initialQuestionCount = 0;


// =====================================
// 1. ANALYZE PROJECT
// =====================================

async function analyzeRequest() {

    const message = requestInput.value.trim();

    errorMessage.textContent = "";

    if (!message) {
        errorMessage.textContent =
            "Please enter a project request first.";

        requestInput.focus();
        return;
    }

    analyzeBtn.disabled = true;
    analyzeBtn.textContent = "Analyzing...";

    results.classList.add("hidden");

    try {

        const response = await fetch("/analyze", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ message })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Analysis failed.");
        }

        originalRequest = message;
        originalAnalysis = data;

        clarificationAnswers = {};

        originalQuestions = Array.isArray(data.questions)
            ? [...data.questions]
            : [];

        initialQuestionCount = originalQuestions.length;

        displayResults(data);

        results.classList.remove("hidden");

        results.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    } catch (error) {

        errorMessage.textContent = error.message;

    } finally {

        analyzeBtn.disabled = false;

        analyzeBtn.innerHTML =
            'Analyze Request <span>→</span>';
    }
}


// =====================================
// 2. DISPLAY ANALYSIS
// =====================================

function displayResults(data) {

    document.getElementById("projectTitle").textContent =
        data.project_title || "New Project";

    document.getElementById("overview").textContent =
        data.overview || "Project overview to be confirmed.";

    document.getElementById("analysisMode").textContent =
        data.mode || "Analysis completed";

    updateRequirementLists(data);

    updateDashboard(data);

    renderQuestions(originalQuestions);

    createScopeDetector();

    updateBrief();
}


// =====================================
// 3. REQUIREMENT LISTS
// =====================================

function updateRequirementLists(data) {

    updateList(
        "confirmedList",
        "confirmedCount",
        data.confirmed || [],
        "confirmed"
    );

    updateList(
        "unclearList",
        "unclearCount",
        data.unclear || [],
        "unclear"
    );

    updateList(
        "missingList",
        "missingCount",
        data.missing || [],
        "missing"
    );
}


function updateList(listId, countId, items, type) {

    const list = document.getElementById(listId);
    const count = document.getElementById(countId);

    if (!list || !count) return;

    count.textContent = items.length;

    list.replaceChildren();

    if (!items.length) {

        list.textContent = "None identified.";

        return;
    }

    items.forEach(item => {

        const requirement = typeof item === "string"
            ? item
            : item.requirement || "Requirement";

        const card = document.createElement("div");

        card.className = "item";

        const heading = document.createElement("strong");

        heading.textContent = requirement;

        const detail = document.createElement("p");

        if (typeof item === "string") {

            detail.textContent = "";

        } else if (type === "confirmed") {

            detail.textContent =
                "Source: " +
                (item.evidence || "Client clarification");

        } else {

            detail.textContent = item.reason || "";
        }

        card.append(heading, detail);

        list.appendChild(card);
    });
}


// =====================================
// 4. QUESTION STATUS HELPERS
// =====================================

function getQuestionText(item) {

    return typeof item === "string"
        ? item
        : item.question || "";
}


function getAnsweredQuestionCount() {

    return originalQuestions.filter(item => {

        const questionText = getQuestionText(item);

        return Boolean(
            clarificationAnswers[questionText] &&
            clarificationAnswers[questionText].trim()
        );

    }).length;
}


function getPendingQuestions() {

    return originalQuestions.filter(item => {

        const questionText = getQuestionText(item);

        return !(
            clarificationAnswers[questionText] &&
            clarificationAnswers[questionText].trim()
        );

    });
}


// =====================================
// 5. SMART READINESS SCORE
// =====================================

function calculateReadiness(data) {

    const confirmed = (data.confirmed || []).length;

    const unclear = (data.unclear || []).length;

    const missing = (data.missing || []).length;

    const totalRequirements =
        confirmed + unclear + missing;

    // Requirement completion score.
    const requirementScore = totalRequirements
        ? (confirmed / totalRequirements) * 100
        : 100;

    // Clarification completion score.
    const totalQuestions = originalQuestions.length;

    const answeredQuestions = getAnsweredQuestionCount();

    const clarificationScore = totalQuestions
        ? (answeredQuestions / totalQuestions) * 100
        : 100;

    // Requirements contribute 70%.
    // Client clarification completion contributes 30%.
    const finalScore = Math.round(
        (requirementScore * 0.70) +
        (clarificationScore * 0.30)
    );

    return Math.max(
        0,
        Math.min(100, finalScore)
    );
}


// =====================================
// 6. SMART RISK DETECTOR
// =====================================

function detectRisks(data) {

    const risks = [];

    // Missing requirements.
    (data.missing || []).forEach(item => {

        risks.push({

            title: typeof item === "string"
                ? item
                : item.requirement || "Missing requirement",

            reason: typeof item === "string"
                ? "Important information is unavailable."
                : item.reason || "Important information is unavailable.",

            level: "High"

        });

    });


    // Unclear requirements.
    (data.unclear || []).forEach(item => {

        risks.push({

            title: typeof item === "string"
                ? item
                : item.requirement || "Unclear requirement",

            reason: typeof item === "string"
                ? "Client clarification is required."
                : item.reason || "Client clarification is required.",

            level: "Medium"

        });

    });


    // Unanswered client questions.
    const pendingQuestions = getPendingQuestions();

    pendingQuestions.forEach(item => {

        const questionText = getQuestionText(item);

        const priority = typeof item === "string"
            ? "Medium"
            : item.priority || "Medium";

        const level = priority.toLowerCase() === "high"
            ? "High"
            : "Medium";

        risks.push({

            title: questionText,

            reason:
                "Client has not answered this clarification question.",

            level: level

        });

    });


    // No unresolved risks.
    if (!risks.length) {

        risks.push({

            title: "No major risks detected",

            reason:
                "All identified requirements and clarification questions have been resolved.",

            level: "Low"

        });

    }

    return risks;
}


// =====================================
// 7. UPDATE DASHBOARD
// =====================================

function updateDashboard(data) {

    const score = calculateReadiness(data);

    const pendingQuestions = getPendingQuestions();

    const confirmed = (data.confirmed || []).length;

    const unclear = (data.unclear || []).length;

    const missing = (data.missing || []).length;


    // Dynamic project status.
    let status = "Needs improvement";

    if (pendingQuestions.length > 0) {

        status = "Client clarifications pending";

    } else if (score >= 90) {

        status = "Project is ready";

    } else if (score >= 80) {

        status = "Project is almost ready";

    } else if (score >= 50) {

        status = "Partially ready";

    }


    const scoreElement =
        document.getElementById("readinessScore");

    const statusElement =
        document.getElementById("readinessStatus");


    if (scoreElement) {

        scoreElement.textContent = score;

    }

    if (statusElement) {

        statusElement.textContent = status;

    }


    // Requirement counts.
    const confirmedElement =
        document.getElementById("dashboardConfirmed");

    const unclearElement =
        document.getElementById("dashboardUnclear");

    const missingElement =
        document.getElementById("dashboardMissing");


    if (confirmedElement) {
        confirmedElement.textContent = confirmed;
    }

    if (unclearElement) {
        unclearElement.textContent = unclear;
    }

    if (missingElement) {
        missingElement.textContent = missing;
    }


    // Risk display.
    const riskList = document.getElementById("riskList");

    if (!riskList) return;

    riskList.replaceChildren();

    detectRisks(data).forEach(risk => {

        const item = document.createElement("div");

        item.className = "risk-item";

        const heading = document.createElement("strong");

        heading.textContent = risk.title;

        const reason = document.createElement("p");

        reason.textContent = risk.reason;

        const level = document.createElement("span");

        level.className = "risk-level";

        level.textContent = risk.level + " Risk";

        item.append(
            heading,
            reason,
            level
        );

        riskList.appendChild(item);

    });
}


// =====================================
// 8. SCOPE CHANGE DETECTOR
// =====================================

function createScopeDetector() {

    if (document.getElementById("scopeChangeCard")) {
        return;
    }

    const card = document.createElement("div");

    card.className = "health-card change-section";

    card.id = "scopeChangeCard";

    const heading = document.createElement("h3");

    heading.textContent = "Compare Project Versions";

    const label = document.createElement("span");

    label.className = "step-label";

    label.textContent = "SCOPE CHANGE DETECTOR";

    const description = document.createElement("p");

    description.textContent =
        "Paste the updated client request to identify scope changes.";

    const textarea = document.createElement("textarea");

    textarea.id = "updatedRequest";

    textarea.placeholder =
        "Paste updated client request here...";

    const button = document.createElement("button");

    button.type = "button";

    button.className = "primary-btn";

    button.id = "compareBtn";

    button.textContent = "Compare Project Changes";

    button.addEventListener(
        "click",
        compareProjectVersions
    );

    const output = document.createElement("div");

    output.id = "comparisonResults";

    card.append(
        label,
        heading,
        description,
        textarea,
        button,
        output
    );

    const dashboard =
        document.querySelector(".health-dashboard");

    if (dashboard) {

        dashboard.appendChild(card);

    } else {

        results.appendChild(card);

    }
}


// =====================================
// 9. QUESTION PROGRESS
// =====================================

function updateQuestionProgress() {

    const answered = getAnsweredQuestionCount();

    const total = initialQuestionCount;

    const text =
        document.getElementById("questionProgress");

    const fill =
        document.getElementById("questionProgressFill");

    if (!text || !fill) return;

    const percentage = total
        ? Math.min(
            100,
            Math.round((answered / total) * 100)
        )
        : 0;

    text.textContent =
        `${answered} of ${total} questions answered (${percentage}%)`;

    fill.style.width = percentage + "%";
}


// =====================================
// 10. CLIENT CLARIFICATION TRACKER
// =====================================

function renderQuestions(questions) {

    const container =
        document.getElementById("questionsList");

    if (!container) return;

    container.replaceChildren();

    const tracker = document.createElement("div");

    tracker.className = "clarification-progress";

    tracker.innerHTML = `
        <p id="questionProgress"></p>
        <div class="progress-track">
            <div id="questionProgressFill" class="progress-fill"></div>
        </div>
    `;

    container.appendChild(tracker);


    if (!questions.length) {

        const message = document.createElement("p");

        message.textContent =
            "No clarification questions were generated.";

        container.appendChild(message);

        updateQuestionProgress();

        return;
    }


    questions.forEach((item, index) => {

        const questionText = getQuestionText(item) || "Question";

        const question = document.createElement("div");

        question.className =
            "question clarification-question";

        const number = document.createElement("span");

        number.className = "question-number";

        number.textContent =
            String(index + 1).padStart(2, "0");

        const content = document.createElement("div");

        content.className = "question-content";

        const heading = document.createElement("strong");

        heading.textContent = questionText;

        const priority = document.createElement("span");

        priority.className = "priority";

        priority.textContent =
            typeof item === "string"
                ? "Normal"
                : item.priority || "Normal";

        const label = document.createElement("label");

        label.textContent = "Client's Answer";

        const answerBox = document.createElement("textarea");

        answerBox.className = "clarification-answer";

        answerBox.placeholder =
            "Enter client's answer here...";

        answerBox.rows = 2;

        answerBox.value =
            clarificationAnswers[questionText] || "";

        const saveButton = document.createElement("button");

        saveButton.type = "button";

        saveButton.className = "primary-btn";

        const status = document.createElement("span");

        status.className = "clarification-status";


        function updateSavedState() {

            const saved =
                clarificationAnswers[questionText];

            if (saved) {

                saveButton.textContent = "Update Answer";

                status.textContent = "✓ Answered";

                status.style.color = "#16a34a";

            } else {

                saveButton.textContent = "Save Answer";

                status.textContent = "Pending";

                status.style.color = "#d97706";

            }
        }


        updateSavedState();


        saveButton.addEventListener("click", () => {

            const answer = answerBox.value.trim();

            if (!answer) {

                status.textContent =
                    "Please enter an answer first.";

                status.style.color = "#dc2626";

                return;
            }

            clarificationAnswers[questionText] = answer;

            updateSavedState();

            updateQuestionProgress();

            // Immediately update readiness and risks.
            if (originalAnalysis) {

                updateDashboard(originalAnalysis);

                updateBrief();

            }

        });


        content.append(
            heading,
            document.createElement("br"),
            priority,
            label,
            answerBox,
            saveButton,
            status
        );

        question.append(number, content);

        container.appendChild(question);

    });


    const resolveButton = document.createElement("button");

    resolveButton.type = "button";

    resolveButton.className = "primary-btn";

    resolveButton.id = "resolveBtn";

    resolveButton.textContent =
        "Resolve Requirements with AI";

    resolveButton.addEventListener(
        "click",
        resolveRequirements
    );

    container.appendChild(resolveButton);

    updateQuestionProgress();

}


// =====================================
// 11. RESOLVE REQUIREMENTS WITH AI
// =====================================

async function resolveRequirements() {

    if (!Object.keys(clarificationAnswers).length) {

        alert(
            "Please save at least one client answer first."
        );

        return;
    }

    const button =
        document.getElementById("resolveBtn");

    if (button) {

        button.disabled = true;

        button.textContent =
            "AI is updating requirements...";

    }

    try {

        const response = await fetch("/resolve", {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({

                original_request: originalRequest,

                answers: clarificationAnswers

            })

        });

        const result = await response.json();

        if (!response.ok) {

            throw new Error(
                result.error || "Resolution failed."
            );

        }


        // Preserve original questions.
        originalAnalysis = {
            ...originalAnalysis,
            ...result,
            questions: originalQuestions
        };


        document.getElementById("projectTitle").textContent =
            originalAnalysis.project_title || "New Project";

        document.getElementById("overview").textContent =
            originalAnalysis.overview || "";

        document.getElementById("analysisMode").textContent =
            originalAnalysis.mode || "AI Requirement Resolution";


        updateRequirementLists(originalAnalysis);

        updateDashboard(originalAnalysis);

        renderQuestions(originalQuestions);

        updateBrief();


        alert(
            "✓ Requirements successfully updated by AI!"
        );


    } catch (error) {

        alert("Error: " + error.message);

        const resolveButton =
            document.getElementById("resolveBtn");

        if (resolveButton) {

            resolveButton.disabled = false;

            resolveButton.textContent =
                "Resolve Requirements with AI";

        }

    }
}


// =====================================
// 12. SCOPE COMPARISON
// =====================================

async function compareProjectVersions() {

    const updated =
        document.getElementById("updatedRequest").value.trim();

    const output =
        document.getElementById("comparisonResults");

    const button =
        document.getElementById("compareBtn");


    if (!updated) {

        output.textContent =
            "Please enter an updated request.";

        return;
    }


    button.disabled = true;

    button.textContent = "AI comparing scope...";

    output.replaceChildren();


    try {

        const response = await fetch("/compare", {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({

                original_request: originalRequest,

                updated_request: updated

            })

        });


        const data = await response.json();


        if (!response.ok) {

            throw new Error(
                data.error || "Comparison failed."
            );

        }


        const sections = [

            ["added", "Newly Added Requirements"],

            ["removed", "Removed Requirements"],

            ["modified", "Modified Requirements"],

            ["unchanged", "Unchanged Requirements"]

        ];


        sections.forEach(([key, title]) => {

            const items = data[key] || [];

            const group = document.createElement("div");

            group.className = "change-group " + key;

            const heading = document.createElement("h4");

            heading.textContent =
                `${title} (${items.length})`;

            group.appendChild(heading);


            items.forEach(item => {

                const entry = document.createElement("div");

                entry.className = "comparison-entry";

                const name = document.createElement("strong");

                name.textContent =
                    item.requirement || "Requirement";

                const reason = document.createElement("p");

                reason.textContent = item.reason || "";

                entry.append(name, reason);


                if (item.old_scope || item.new_scope) {

                    const oldScope =
                        document.createElement("p");

                    oldScope.textContent =
                        "Previous: " + (item.old_scope || "");


                    const newScope =
                        document.createElement("p");

                    newScope.textContent =
                        "Updated: " + (item.new_scope || "");


                    entry.append(oldScope, newScope);

                }


                group.appendChild(entry);

            });


            output.appendChild(group);

        });


        const summary = document.createElement("p");

        summary.textContent =
            "AI Summary: " + (data.summary || "");

        output.appendChild(summary);


    } catch (error) {

        output.textContent = error.message;

    } finally {

        button.disabled = false;

        button.textContent =
            "Compare Project Changes";

    }
}


// =====================================
// 13. FINAL PROJECT BRIEF
// =====================================

function createFinalBrief(data) {

    function formatItems(items, type) {

        if (!items || !items.length) {
            return "None";
        }

        return items.map(item => {

            if (typeof item === "string") {

                return "- " + item;

            }

            const name =
                item.requirement || "Requirement";


            if (type === "confirmed") {

                return `- ${name}
  Source: ${item.evidence || "Client clarification"}`;

            }


            return `- ${name}: ${item.reason || "To Be Confirmed"}`;

        }).join("\n");

    }


    const answers = Object.entries(clarificationAnswers)

        .map(([question, answer]) =>

            `Question: ${question}\nClient Answer: ${answer}`

        )

        .join("\n\n");


    const deliverables = (data.deliverables || [])

        .map(item => "- " + (

            typeof item === "string"
                ? item
                : item.requirement || "Deliverable"

        ))

        .join("\n");


    return `BRIEFREADY - FINAL PROJECT BRIEF

PROJECT TITLE
${data.project_title || "New Project"}

PROJECT OVERVIEW
${data.overview || "To Be Confirmed"}

CONFIRMED REQUIREMENTS
${formatItems(data.confirmed, "confirmed")}

UNCLEAR REQUIREMENTS
${formatItems(data.unclear, "unclear")}

MISSING INFORMATION
${formatItems(data.missing, "missing")}

CLIENT CLARIFICATION ANSWERS
${answers || "No answers submitted."}

PROJECT DELIVERABLES
${deliverables || "To Be Confirmed"}

BRIEF READINESS SCORE
${calculateReadiness(data)}/100

PENDING CLIENT QUESTIONS
${getPendingQuestions().map(item => "- " + getQuestionText(item)).join("\n") || "None"}

NOTE
All unresolved requirements must be confirmed with the client before development begins.

BriefReady - Understand. Clarify. Deliver.`;

}


function updateBrief() {

    const brief =
        document.getElementById("finalBrief");

    if (brief && originalAnalysis) {

        brief.value = createFinalBrief(originalAnalysis);

    }

}


// =====================================
// 14. COPY BRIEF
// =====================================

async function copyBrief() {

    const brief =
        document.getElementById("finalBrief");

    try {

        await navigator.clipboard.writeText(brief.value);

        alert("Project brief copied successfully!");

    } catch (error) {

        brief.select();

        document.execCommand("copy");

        alert("Project brief copied!");

    }

}


// =====================================
// 15. DOWNLOAD BRIEF
// =====================================

function downloadBrief() {

    const brief =
        document.getElementById("finalBrief");

    const blob = new Blob(
        [brief.value],
        {
            type: "text/plain;charset=utf-8"
        }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download = "BriefReady_Project_Brief.txt";

    document.body.appendChild(link);

    link.click();

    link.remove();

    URL.revokeObjectURL(url);

}


// =====================================
// 16. RESET APPLICATION
// =====================================

function resetApp() {

    requestInput.value = "";

    errorMessage.textContent = "";

    originalAnalysis = null;

    originalRequest = "";

    clarificationAnswers = {};

    originalQuestions = [];

    initialQuestionCount = 0;

    results.classList.add("hidden");


    document.getElementById("questionsList").replaceChildren();

    document.getElementById("finalBrief").value = "";


    const scope =
        document.getElementById("scopeChangeCard");

    if (scope) {

        scope.remove();

    }


    const score =
        document.getElementById("readinessScore");

    const status =
        document.getElementById("readinessStatus");


    if (score) score.textContent = "0";

    if (status) {
        status.textContent = "Waiting for analysis";
    }


    [
        "dashboardConfirmed",
        "dashboardUnclear",
        "dashboardMissing"
    ].forEach(id => {

        const element = document.getElementById(id);

        if (element) {
            element.textContent = "0";
        }

    });


    const riskList =
        document.getElementById("riskList");

    if (riskList) {
        riskList.replaceChildren();
    }


    window.scrollTo({

        top: 0,

        behavior: "smooth"

    });

}
