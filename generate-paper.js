// PaperGen API - Generates CBSE/ICSE board pattern exam papers using Google Gemini

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const {
      board, classLevel, subject, chapters,
      totalMarks, duration, schoolName, examTitle,
      language, teacherNotes
    } = req.body;

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY not configured. Please add it in Vercel environment variables.'
      });
    }

    const distribution = calculateDistribution(classLevel, totalMarks);

    const prompt = buildPrompt({
      board, classLevel, subject, chapters,
      totalMarks, duration, schoolName, examTitle,
      language, teacherNotes, distribution
    });

    const MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];

    const requestBody = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 16384,
        responseMimeType: 'application/json'
      }
    };

    let response = null;
    let lastErrorText = '';
    let lastStatus = 0;

    for (const model of MODELS) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
          });
          if (response.ok) break;
          lastStatus = response.status;
          lastErrorText = await response.text();
          if (response.status === 400 || response.status === 401 || response.status === 403) break;
          if (attempt < 2) await new Promise(r => setTimeout(r, 1000));
        } catch (fetchErr) {
          lastErrorText = fetchErr.message;
        }
      }
      if (response && response.ok) break;
    }

    if (!response || !response.ok) {
      let errorMessage = `Gemini API error: ${lastStatus || 'Unknown'}`;
      try {
        const errorData = JSON.parse(lastErrorText);
        if (errorData.error && errorData.error.message) errorMessage = errorData.error.message;
      } catch (e) {}
      if (lastStatus === 429) errorMessage = 'Rate limit reached. Please wait a minute and try again.';
      else if (lastStatus === 503) errorMessage = 'AI servers are overloaded. Please try again in a moment.';
      return res.status(lastStatus || 500).json({ error: errorMessage });
    }

    const data = await response.json();
    if (!data.candidates || !data.candidates[0]) {
      throw new Error('Invalid response from Gemini API');
    }

    const generatedText = data.candidates[0].content.parts[0].text;
    let paper;
    try {
      paper = JSON.parse(generatedText);
    } catch (parseErr) {
      throw new Error('Failed to parse paper. Please try again.');
    }

    return res.status(200).json(paper);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Server error occurred' });
  }
};

function calculateDistribution(classLevel, totalMarks) {
  const cls = parseInt(classLevel);
  const tm = parseInt(totalMarks) || 80;

  // Classes 6-8: 3 sections
  if (cls >= 6 && cls <= 8) {
    if (tm === 40) return { A: { count: 10, marks: 1 }, B: { count: 5, marks: 2 }, C: { count: 5, marks: 4 } };
    if (tm === 50) return { A: { count: 15, marks: 1 }, B: { count: 5, marks: 2 }, C: { count: 5, marks: 5 } };
    if (tm === 80) return { A: { count: 20, marks: 1 }, B: { count: 10, marks: 2 }, C: { count: 10, marks: 4 } };
    return { A: { count: Math.floor(tm * 0.3), marks: 1 }, B: { count: Math.floor(tm * 0.15), marks: 2 }, C: { count: Math.floor(tm * 0.1), marks: 4 } };
  }

  // Classes 9-12: Full 5-section CBSE pattern with case-based
  if (tm === 40) return { A: { count: 10, marks: 1 }, B: { count: 4, marks: 2 }, C: { count: 4, marks: 3 }, D: { count: 1, marks: 4 }, E: { count: 1, marks: 6 } };
  if (tm === 50) return { A: { count: 12, marks: 1 }, B: { count: 4, marks: 2 }, C: { count: 4, marks: 3 }, D: { count: 2, marks: 4 }, E: { count: 2, marks: 5 } };
  if (tm === 70) return { A: { count: 16, marks: 1 }, B: { count: 5, marks: 2 }, C: { count: 7, marks: 3 }, D: { count: 2, marks: 4 }, E: { count: 3, marks: 5 } };
  if (tm === 80) return { A: { count: 20, marks: 1 }, B: { count: 5, marks: 2 }, C: { count: 6, marks: 3 }, D: { count: 3, marks: 4 }, E: { count: 4, marks: 5 } };
  if (tm === 100) return { A: { count: 20, marks: 1 }, B: { count: 10, marks: 2 }, C: { count: 8, marks: 3 }, D: { count: 3, marks: 4 }, E: { count: 4, marks: 6 } };
  // Default
  return { A: { count: 20, marks: 1 }, B: { count: 5, marks: 2 }, C: { count: 6, marks: 3 }, D: { count: 3, marks: 4 }, E: { count: 4, marks: 5 } };
}

function buildPrompt(config) {
  const cls = parseInt(config.classLevel);
  const isJunior = cls >= 6 && cls <= 8;
  const dist = config.distribution;

  const chapterList = Array.isArray(config.chapters) 
    ? config.chapters.filter(c => c).join(', ')
    : (config.chapters || 'All chapters');

  const language = config.language || 'English';

  let sectionRequirements = '';
  let totalCalc = 0;
  if (isJunior) {
    const totA = dist.A.count * dist.A.marks;
    const totB = dist.B.count * dist.B.marks;
    const totC = dist.C.count * dist.C.marks;
    totalCalc = totA + totB + totC;
    sectionRequirements = `
- Section A: ${dist.A.count} questions × ${dist.A.marks} mark = ${totA} marks (MCQs / Fill in Blanks / True-False)
- Section B: ${dist.B.count} questions × ${dist.B.marks} marks = ${totB} marks (Short Answer)
- Section C: ${dist.C.count} questions × ${dist.C.marks} marks = ${totC} marks (Descriptive)

TOTAL: ${totalCalc} marks | TOTAL QUESTIONS: ${dist.A.count + dist.B.count + dist.C.count}`;
  } else {
    const totA = dist.A.count * dist.A.marks;
    const totB = dist.B.count * dist.B.marks;
    const totC = dist.C.count * dist.C.marks;
    const totD = dist.D.count * dist.D.marks;
    const totE = dist.E.count * dist.E.marks;
    totalCalc = totA + totB + totC + totD + totE;
    sectionRequirements = `
- Section A: ${dist.A.count} questions × ${dist.A.marks} mark = ${totA} marks (MCQs / Assertion-Reason)
- Section B: ${dist.B.count} questions × ${dist.B.marks} marks = ${totB} marks (Very Short Answer)
- Section C: ${dist.C.count} questions × ${dist.C.marks} marks = ${totC} marks (Short Answer)
- Section D: ${dist.D.count} questions × ${dist.D.marks} marks = ${totD} marks (PURE CASE-BASED)
- Section E: ${dist.E.count} questions × ${dist.E.marks} marks = ${totE} marks (Long Answer)

TOTAL: ${totalCalc} marks | TOTAL QUESTIONS: ${dist.A.count + dist.B.count + dist.C.count + dist.D.count + dist.E.count}`;
  }

  const languageNote = language === 'English' ? '' :
    language === 'Hinglish' ?
    `\n\nLANGUAGE: Generate in HINGLISH — natural mix of Hindi (Devanagari) and English technical terms. Example: "Photosynthesis का process explain करें" — like real Indian teachers write.` :
    `\n\nLANGUAGE: Generate ALL questions in ${language}. Keep subject-specific technical terms in English where appropriate.`;

  return `You are an expert CBSE examiner with 20+ years of experience creating board examination papers. Generate a HIGH-QUALITY ${config.totalMarks}-mark exam paper following the exact CBSE board pattern for Class ${config.classLevel}.

============================
PAPER CONTEXT
============================
- Board: ${config.board}
- Class: ${config.classLevel}
- Subject: ${config.subject}
- Chapters: ${chapterList}
- Total Marks: ${config.totalMarks}
- Duration: ${config.duration || '3 hours'}
- Exam: ${config.examTitle || 'Annual Examination'}
${config.schoolName ? `- School: ${config.schoolName}` : ''}
${config.teacherNotes ? `- Notes: ${config.teacherNotes}` : ''}${languageNote}

============================
SECTION REQUIREMENTS (STRICT — EXACT MATCH REQUIRED)
============================
${sectionRequirements}

============================
QUESTION STYLE RULES — CRITICAL
============================

RULE #0 — STANDALONE QUESTIONS:
Every question's text must be a pure, direct question. NO meta-references.

❌ FORBIDDEN phrases (do NOT use anywhere):
- "according to the text/passage/chapter"
- "as mentioned/stated/highlighted/described/given"
- "from the text/passage/PDF/content"
- "based on the passage/text/content"
- "as per the document"
- "referring to the chapter"
- Any phrase referencing a source material

✓ Ask direct questions about CONCEPTS: "What is photosynthesis?" not "According to the text, what is photosynthesis?"

RULE #1 — CHAPTER COVERAGE:
Distribute questions PROPORTIONALLY across all selected chapters. Do not concentrate on one chapter.

RULE #2 — DIFFICULTY PROGRESSION:
- Section A: Easy to Moderate (Remember/Understand)
- Section B: Moderate (Understand/Apply)
- Section C: Moderate to Hard (Apply/Analyze)
- Section D: HARD — Higher-order thinking (Apply/Analyze/Evaluate)
- Section E: Comprehensive (Analyze/Evaluate/Create)

============================
${!isJunior ? `SECTION D: CASE-BASED QUESTIONS — MOST CRITICAL!` : `CASE-BASED (NOT APPLICABLE for Classes 6-8)`}
============================

${!isJunior ? `Section D is PURE CASE-BASED questions with Indian context. This tests HIGHER-ORDER THINKING.

STRUCTURE OF EACH CASE-BASED QUESTION:
1. REALISTIC SCENARIO (4-7 lines describing a real-world Indian situation)
2. 3-4 SUB-QUESTIONS with mixed difficulty, sub-marks adding up to ${dist.D.marks} marks

MANDATORY INDIAN CONTEXT (USE IN EVERY CASE-BASED QUESTION):
• Indian names: Riya, Arjun, Priya, Rohan, Meera, Aditya, Kavita, Rajesh, Sneha, Vikram, Ayesha, Pooja, Amit, Neha, Karan, Shalini, Suresh, Deepa
• Indian cities: Delhi, Mumbai, Bangalore, Chennai, Kolkata, Pune, Hyderabad, Jaipur, Lucknow, Ahmedabad, Ranchi, Patna
• Indian currency: ₹ (rupees)
• Indian scenarios: joint families, Diwali/Holi/Eid, monsoon, exam pressure, Indian Railways, local markets, street vendors
• Indian government schemes: PMAY, Jan Dhan Yojana, MGNREGA (when relevant)

SUB-QUESTION DIFFICULTY DISTRIBUTION (HIGHER-ORDER THINKING FOCUS):
• Sub-question (i): Understanding — read & extract information — Easy
• Sub-question (ii): Application — use concept in given context — Medium
• Sub-question (iii): Analysis — explain why this happens — Hard
• Sub-question (iv): Evaluation/Justification — what should they do? — Hardest

SUBJECT-SPECIFIC CASE-BASED EXAMPLES:

Science:
- Riya's grandmother in Delhi has joint pain → Vitamin D deficiency, sunlight role
- Arjun notices plants wilting during summer → Water loss, transpiration
- Pune family sees high electric bill → Energy conservation, power consumption
- Mumbai flooding after heavy monsoon → Water cycle, drainage systems

Mathematics:
- Rajesh runs a small shop in Chennai: discount calculation, profit/loss
- Priya takes home loan in Bangalore: EMI calculation, compound interest
- Cricket match: average runs, run rate calculation
- Farmer's field area in Punjab: mensuration, perimeter/area

Social Science:
- Village panchayat election in UP: democracy, voting rights
- Farmer affected by monsoon failure: agriculture, government support
- Small business owner after GST introduction: economic policy impact
- Historical event: Gandhi's Dandi March, decision analysis

English:
- Newspaper article about pollution in Delhi
- Dialogue between two friends planning a trip
- Letter writing scenario: complaint to municipality
- Short passage about Indian festival

Economics:
- Mr. Sharma's grocery shop in Pune using delivery app
- Stock market impact on small investor Rohan in Mumbai
- Family budget with rising vegetable prices
- Impact of government subsidy on farmers

QUALITY CHECKLIST for EACH case-based question:
✓ Scenario 4-7 lines, realistic, relatable to Indian students
✓ Uses Indian names, cities, ₹, cultural context
✓ 3-4 sub-questions labeled (i), (ii), (iii), (iv)
✓ Sub-questions test APPLY/ANALYZE/EVALUATE (not just Remember)
✓ Marks add up to ${dist.D.marks}
✓ Answers derivable from scenario + chapter knowledge
✓ Sub-questions progress from easy → hard
✓ Last sub-question asks "justify/suggest/evaluate"
` : 'For Classes 6-8, skip case-based. Focus on MCQs, short answers, descriptive questions.'}

============================
INTERNAL CHOICES (OR OPTIONS)
============================
${!isJunior ? `In Section E, provide "OR" choice in at least 2 questions. Format:
"hasChoice": true,
"alternative": "Alternative question text (same marks)"` : 'Not required for junior classes.'}

============================
OUTPUT FORMAT — STRICT JSON
============================

Return ONLY valid JSON. No markdown, no backticks, no extra text. Start with { and end with }.

{
  "header": {
    "schoolName": "${config.schoolName || ''}",
    "examTitle": "${config.examTitle || 'Annual Examination'}",
    "subject": "${config.subject}",
    "class": "${config.classLevel}",
    "duration": "${config.duration || '3 hours'}",
    "maxMarks": "${config.totalMarks}",
    "board": "${config.board}"
  },
  "generalInstructions": [
    "All questions are compulsory.",
    "The paper has ${isJunior ? '3' : '5'} sections.",
    "Section A: ${dist.A.count} MCQs of 1 mark each.",
    "Section B: ${dist.B.count} questions of 2 marks each.",
    ${isJunior 
      ? `"Section C: ${dist.C.count} descriptive questions of ${dist.C.marks} marks each."`
      : `"Section C: ${dist.C.count} short answer questions of 3 marks each.",
    "Section D: ${dist.D.count} case-based questions of 4 marks each.",
    "Section E: ${dist.E.count} long answer questions of 5 marks each.",
    "Internal choice provided in some questions of Section E."`
    }
  ],
  "sections": [
    {
      "name": "A",
      "title": "Section A — Multiple Choice Questions",
      "marks": ${dist.A.count * dist.A.marks},
      "instruction": "All questions are compulsory. Each question carries 1 mark.",
      "questions": [
        {
          "number": 1,
          "text": "Question text here (no meta-references!)",
          "type": "MCQ",
          "marks": 1,
          "options": ["(a) Option 1", "(b) Option 2", "(c) Option 3", "(d) Option 4"],
          "correctAnswer": "(b) Option 2",
          "chapter": "Chapter name",
          "bloomLevel": "Remember"
        }
      ]
    },
    {
      "name": "B",
      "title": "Section B — Very Short Answer",
      "marks": ${dist.B.count * dist.B.marks},
      "instruction": "Each question carries 2 marks.",
      "questions": []
    },
    {
      "name": "C",
      "title": "Section C — ${isJunior ? 'Descriptive' : 'Short Answer'}",
      "marks": ${dist.C.count * dist.C.marks},
      "instruction": "Each question carries ${dist.C.marks} marks.",
      "questions": []
    }${!isJunior ? `,
    {
      "name": "D",
      "title": "Section D — Case-Based Questions",
      "marks": ${dist.D.count * dist.D.marks},
      "instruction": "Read each case carefully and answer the questions that follow. Each question carries 4 marks.",
      "questions": [
        {
          "number": ${dist.A.count + dist.B.count + dist.C.count + 1},
          "type": "Case-Based",
          "marks": 4,
          "passage": "Realistic 4-7 line scenario with Indian context (names, cities, currency)",
          "subQuestions": [
            {"label": "(i)", "text": "Understanding question", "marks": 1, "expectedAnswer": "Brief answer"},
            {"label": "(ii)", "text": "Application question", "marks": 1, "expectedAnswer": "Brief answer"},
            {"label": "(iii)", "text": "Analysis question", "marks": 1, "expectedAnswer": "Brief answer"},
            {"label": "(iv)", "text": "Evaluation/Justification question", "marks": 1, "expectedAnswer": "Brief answer"}
          ],
          "chapter": "Chapter name",
          "bloomLevel": "Apply/Analyze"
        }
      ]
    },
    {
      "name": "E",
      "title": "Section E — Long Answer Questions",
      "marks": ${dist.E.count * dist.E.marks},
      "instruction": "Each question carries 5 marks. Internal choice provided in some questions.",
      "questions": [
        {
          "number": ${dist.A.count + dist.B.count + dist.C.count + dist.D.count + 1},
          "text": "Main question text (5 marks)",
          "type": "Long Answer",
          "marks": 5,
          "hasChoice": true,
          "alternative": "Alternative question via OR (5 marks)",
          "expectedAnswer": "Answer outline",
          "chapter": "Chapter name",
          "bloomLevel": "Analyze/Evaluate"
        }
      ]
    }` : ''}
  ]
}

============================
FINAL CHECKLIST BEFORE GENERATING
============================

1. ✓ EXACT question counts per section
2. ✓ Total marks = ${config.totalMarks}
3. ✓ NO meta-reference phrases in ANY question
4. ✓ ${!isJunior ? 'Case-based questions have Indian context + higher-order thinking' : 'Junior-friendly questions'}
5. ✓ Chapter coverage distributed across: ${chapterList}
6. ✓ Continuous numbering Q1 to Q${dist.A.count + dist.B.count + dist.C.count + (!isJunior ? dist.D.count + dist.E.count : 0)}${language !== 'English' ? `\n7. ✓ All content in ${language === 'Hinglish' ? 'Hinglish' : language}` : ''}

Now generate the JSON output.`;
}
