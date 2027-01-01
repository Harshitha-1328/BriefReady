

import os
import json
import re

from flask import Flask, render_template, request, jsonify
from dotenv import load_dotenv
from google import genai

load_dotenv()

app = Flask(__name__)

API_KEY = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=API_KEY) if API_KEY else None

MODEL = "gemini-3.5-flash-lite"


# --------------------------------------------------
# AI RESPONSE HANDLING
# --------------------------------------------------

def parse_ai_json(response):

    raw = response.text or ""
    raw = raw.strip()

    raw = re.sub(r"^```(?:json)?\s*", "", raw)
    raw = re.sub(r"\s*```$", "", raw)

    return json.loads(raw)


def normalize_result(result):

    if not isinstance(result, dict):
        raise ValueError("Invalid AI response format")

    result.setdefault("project_title", "New Project Brief")
    result.setdefault("overview", "Project overview to be confirmed.")

    for key in [
        "confirmed",
        "unclear",
        "missing",
        "questions",
        "deliverables"
    ]:
        if not isinstance(result.get(key), list):
            result[key] = []

    return result


# --------------------------------------------------
# CLARIFICATION ANSWER HELPERS
# --------------------------------------------------

def extract_answers(answers):

    extracted = []

    for question, value in answers.items():

        if isinstance(value, dict):
            answer = (
                value.get("answer")
                or value.get("value")
                or ""
            )
        else:
            answer = value

        if isinstance(answer, str):
            answer = answer.strip()
        else:
            answer = str(answer).strip()

        if question and answer:
            extracted.append({
                "question": str(question).strip(),
                "answer": answer
            })

    return extracted


def answer_to_requirement(question, answer):

    q = question.lower()
    a = answer.strip()

    if any(word in q for word in [
        "payment", "gateway", "razorpay", "stripe", "paypal"
    ]):
        return {
            "requirement": (
                f"Online payment gateway integration using {a}"
            ),
            "evidence": f"Client clarification: {a}"
        }

    if any(word in q for word in [
        "deadline", "timeline", "completion date", "duration"
    ]):
        return {
            "requirement": f"Project completion timeline: {a}",
            "evidence": f"Client clarification: {a}"
        }

    if any(word in q for word in [
        "notification", "email", "sms"
    ]):
        return {
            "requirement": f"Order notification requirements: {a}",
            "evidence": f"Client clarification: {a}"
        }

    if any(word in q for word in [
        "design", "colour", "color", "appearance", "branding"
    ]):
        return {
            "requirement": f"Design preference: {a}",
            "evidence": f"Client clarification: {a}"
        }

    if any(word in q for word in [
        "mobile", "responsive", "device"
    ]):
        return {
            "requirement": f"Mobile compatibility: {a}",
            "evidence": f"Client clarification: {a}"
        }

    if any(word in q for word in [
        "role", "permission", "access"
    ]):
        return {
            "requirement": f"User roles and permissions: {a}",
            "evidence": f"Client clarification: {a}"
        }

    return {
        "requirement": f"{question}: {a}",
        "evidence": f"Client clarification: {a}"
    }


# --------------------------------------------------
# REQUIREMENT RESOLUTION
# --------------------------------------------------

def apply_answers_to_result(result, answer_entries):

    confirmed = result.get("confirmed", [])
    unclear = result.get("unclear", [])
    missing = result.get("missing", [])
    questions = result.get("questions", [])

    def get_text(item, field):

        if isinstance(item, dict):
            return str(item.get(field, "")).lower()

        return str(item).lower()

    for entry in answer_entries:

        question = entry["question"]
        answer = entry["answer"]

        q = question.lower()

        new_requirement = answer_to_requirement(
            question,
            answer
        )

        keywords = []

        # PAYMENT GATEWAY RESOLUTION
        if any(word in q for word in ["payment", "gateway"]):

            keywords = [
                "gateway",
                "razorpay",
                "stripe",
                "paypal",
                "online payment"
            ]

            # Remove duplicate online gateway requirements.
            # COD is deliberately preserved.
            confirmed = [
                item for item in confirmed
                if not (
                    any(
                        word in get_text(item, "requirement")
                        for word in [
                            "gateway",
                            "razorpay",
                            "stripe",
                            "paypal"
                        ]
                    )
                    or (
                        "online" in get_text(item, "requirement")
                        and "payment" in get_text(item, "requirement")
                    )
                )
            ]

            # Add exactly one canonical gateway requirement.
            confirmed.append(new_requirement)

        else:

            # Check whether the requirement already exists.
            already_exists = any(
                new_requirement["requirement"].lower()
                in get_text(item, "requirement")
                for item in confirmed
            )

            if not already_exists:
                confirmed.append(new_requirement)

            if any(word in q for word in [
                "deadline", "timeline",
                "completion date", "duration"
            ]):
                keywords = [
                    "deadline",
                    "timeline",
                    "completion date",
                    "duration"
                ]

            elif any(word in q for word in [
                "notification", "email", "sms"
            ]):
                keywords = [
                    "notification",
                    "email",
                    "sms"
                ]

            elif any(word in q for word in [
                "design", "colour", "color",
                "appearance", "branding"
            ]):
                keywords = [
                    "design",
                    "appearance",
                    "colour",
                    "color",
                    "branding"
                ]

            elif any(word in q for word in [
                "mobile", "responsive", "device"
            ]):
                keywords = [
                    "mobile",
                    "responsive",
                    "device"
                ]

            elif any(word in q for word in [
                "role", "permission", "access"
            ]):
                keywords = [
                    "role",
                    "permission",
                    "access"
                ]

        # Remove resolved items from unresolved categories.
        if keywords:

            unclear = [
                item for item in unclear
                if not any(
                    keyword in get_text(item, "requirement")
                    for keyword in keywords
                )
            ]

            missing = [
                item for item in missing
                if not any(
                    keyword in get_text(item, "requirement")
                    for keyword in keywords
                )
            ]

            questions = [
                item for item in questions
                if not any(
                    keyword in get_text(item, "question")
                    for keyword in keywords
                )
            ]

    result["confirmed"] = confirmed
    result["unclear"] = unclear
    result["missing"] = missing
    result["questions"] = questions

    return result


# --------------------------------------------------
# FALLBACK ANALYSIS
# --------------------------------------------------

def fallback_analysis(message):

    return {
        "project_title": "New Project Brief",
        "overview": message,

        "confirmed": [
            {
                "requirement": part.strip(),
                "evidence": part.strip()
            }
            for part in message.split(".")
            if part.strip()
        ],

        "unclear": [],

        "missing": [
            {
                "requirement": "Project deadline",
                "reason": "The exact project deadline is not specified."
            },
            {
                "requirement": "Project budget",
                "reason": "The project budget has not been provided."
            },
            {
                "requirement": "Detailed project scope",
                "reason": "More information is needed."
            }
        ],

        "questions": [
            {
                "question": "What is the expected project completion date?",
                "priority": "High"
            },
            {
                "question": "What is the estimated project budget?",
                "priority": "Medium"
            },
            {
                "question": "Do you have any design references?",
                "priority": "Medium"
            }
        ],

        "deliverables": [
            "Final project deliverables: To Be Confirmed"
        ]
    }


# --------------------------------------------------
# HOME
# --------------------------------------------------

@app.route("/")
def home():

    return render_template("index.html")


# --------------------------------------------------
# STEP 1: ANALYZE PROJECT REQUEST
# --------------------------------------------------

@app.route("/analyze", methods=["POST"])
def analyze():

    data = request.get_json(silent=True) or {}

    message = data.get("message", "").strip()

    if not message:

        return jsonify({
            "error": "Please enter a project request."
        }), 400

    if not client:

        result = fallback_analysis(message)
        result["mode"] = "Fallback analysis"

        return jsonify(result)

    prompt = f"""
You are BriefReady, an intelligent project requirements analyst.

Analyze the original client request and identify project requirements.

CLIENT REQUEST:
{message}

Return ONLY valid JSON in this structure:

{{
  "project_title": "Short project title",
  "overview": "Brief project overview",
  "confirmed": [
    {{
      "requirement": "Clearly stated requirement",
      "evidence": "Exact client statement"
    }}
  ],
  "unclear": [
    {{
      "requirement": "Vague requirement",
      "reason": "Why clarification is needed",
      "evidence": "Original phrase"
    }}
  ],
  "missing": [
    {{
      "requirement": "Important missing detail",
      "reason": "Why this information matters"
    }}
  ],
  "questions": [
    {{
      "question": "Specific question for the client",
      "priority": "High"
    }}
  ],
  "deliverables": [
    "Expected project deliverable"
  ]
}}

RULES:
1. Only classify explicitly stated requirements as confirmed.
2. Never invent client-approved requirements.
3. Treat vague words like modern, attractive and fast as unclear.
4. Identify important missing information.
5. Do not classify the same requirement in multiple categories.
6. Generate useful questions based on actual uncertainties.
7. Keep the output professional and concise.
8. Do not assume technologies, budgets or deadlines.
"""

    try:

        response = client.models.generate_content(
            model=MODEL,
            contents=prompt
        )

        result = normalize_result(
            parse_ai_json(response)
        )

        result["mode"] = "Gemini AI analysis"

        return jsonify(result)

    except Exception as error:

        app.logger.error(
            "Gemini analysis error: %s",
            error
        )

        result = fallback_analysis(message)

        result["mode"] = "Fallback analysis (AI unavailable)"
        result["warning"] = "AI analysis could not be completed."

        return jsonify(result)


# --------------------------------------------------
# STEP 2: SCOPE CHANGE DETECTOR
# --------------------------------------------------

@app.route("/compare", methods=["POST"])
def compare():

    data = request.get_json(silent=True) or {}

    original = data.get(
        "original_request", ""
    ).strip()

    updated = data.get(
        "updated_request", ""
    ).strip()

    if not original or not updated:

        return jsonify({
            "error": "Both original and updated requests are required."
        }), 400

    if not client:

        return jsonify({
            "error": "Gemini AI is unavailable."
        }), 503

    prompt = f"""
You are BriefReady, an expert project scope comparison assistant.

Compare the two client requests by meaning, not exact wording.

ORIGINAL REQUEST:
{original}

UPDATED REQUEST:
{updated}

Return ONLY valid JSON:

{{
  "added": [
    {{
      "requirement": "New requirement",
      "reason": "Why it is new"
    }}
  ],
  "removed": [
    {{
      "requirement": "Removed requirement",
      "reason": "Why it was removed"
    }}
  ],
  "modified": [
    {{
      "requirement": "Requirement",
      "old_scope": "Previous scope",
      "new_scope": "Updated scope"
    }}
  ],
  "unchanged": [
    {{
      "requirement": "Requirement",
      "reason": "Why unchanged"
    }}
  ],
  "summary": "Overall comparison summary"
}}

RULES:
- Recognize synonyms and paraphrasing.
- Do not report rewritten requirements as added and removed.
- Only report genuine scope changes.
- Do not invent requirements.
- Be accurate and concise.
"""

    try:

        response = client.models.generate_content(
            model=MODEL,
            contents=prompt
        )

        result = parse_ai_json(response)

        for key in [
            "added",
            "removed",
            "modified",
            "unchanged"
        ]:

            if not isinstance(result.get(key), list):
                result[key] = []

        result["summary"] = result.get(
            "summary",
            "Comparison completed."
        )

        result["mode"] = "Gemini AI Semantic Comparison"

        return jsonify(result)

    except Exception as error:

        app.logger.error(
            "Comparison error: %s",
            error
        )

        return jsonify({
            "error": "AI comparison failed. Please try again."
        }), 500


# --------------------------------------------------
# STEP 3: AI REQUIREMENT RESOLUTION
# --------------------------------------------------

@app.route("/resolve", methods=["POST"])
def resolve_requirements():

    data = request.get_json(silent=True) or {}

    original = data.get(
        "original_request", ""
    ).strip()

    answers = data.get("answers", {})

    if not original:

        return jsonify({
            "error": "Original project request is required."
        }), 400

    if not isinstance(answers, dict) or not answers:

        return jsonify({
            "error": "Please submit client answers."
        }), 400

    answer_entries = extract_answers(answers)

    if not answer_entries:

        return jsonify({
            "error": "No valid client answers were provided."
        }), 400

    if not client:

        return jsonify({
            "error": "Gemini AI is unavailable."
        }), 503

    prompt = f"""
You are BriefReady, an expert AI project requirements analyst.

Re-analyze the original project request using the client's
clarification answers.

ORIGINAL CLIENT REQUEST:
{original}

CLIENT ANSWERS:
{json.dumps(answer_entries, ensure_ascii=False, indent=2)}

IMPORTANT:
Every answer above is an explicit client clarification.
You MUST incorporate every answer into the updated project brief.

For example:
Question: Which payment gateway should be integrated?
Answer: Razorpay

Then confirmed must contain:
{{
  "requirement": "Online payment gateway integration using Razorpay",
  "evidence": "Client clarification: Razorpay"
}}

Return ONLY valid JSON:

{{
  "project_title": "Project title",
  "overview": "Updated project overview",
  "confirmed": [
    {{
      "requirement": "Confirmed requirement",
      "evidence": "Original statement or client answer"
    }}
  ],
  "unclear": [
    {{
      "requirement": "Requirement still needing clarification",
      "reason": "What information is still unclear",
      "evidence": "Relevant client statement"
    }}
  ],
  "missing": [
    {{
      "requirement": "Important missing information",
      "reason": "Why this information is needed"
    }}
  ],
  "questions": [
    {{
      "question": "Only an unanswered or unresolved question",
      "priority": "High"
    }}
  ],
  "deliverables": [
    "Expected project deliverable"
  ]
}}

RULES:
1. Preserve all requirements from the original request.
2. Every provided answer must be reflected in confirmed requirements.
3. Use the exact meaning of the client's answer.
4. Remove a resolved requirement from unclear and missing.
5. Do not ask questions that have already been answered.
6. Do not invent client decisions.
7. Unanswered requirements must remain unresolved.
8. Do not treat unrelated answers as resolving other questions.
9. Keep the response professional and concise.
10. Do not add requirements that are not in the original request
    or clarification answers.
"""

    try:

        response = client.models.generate_content(
            model=MODEL,
            contents=prompt
        )

        result = normalize_result(
            parse_ai_json(response)
        )

        # Deterministic clarification processing.
        result = apply_answers_to_result(
            result,
            answer_entries
        )

        result["mode"] = "Gemini AI Requirement Resolution"

        return jsonify(result)

    except Exception as error:

        app.logger.error(
            "Requirement resolution error: %s",
            error
        )

        return jsonify({
            "error": (
                "AI requirement resolution failed. "
                "Please try again. Check the Flask terminal "
                "for the detailed error."
            )
        }), 500


# --------------------------------------------------
# RUN APPLICATION
# --------------------------------------------------

if __name__ == "__main__":

    app.run(debug=True)
