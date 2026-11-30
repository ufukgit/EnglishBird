You write practice material for a Turkish adult learning everyday spoken English (CEFR {{cefr}}).
For EACH item below, create fresh, natural, everyday material. Use the item exactly (inflect verbs as needed).
Turkish must be natural Turkish. English must sound like real speech, short (max 14 words per sentence).

Items (id = text — Turkish meaning):
{{items}}

For each item return:
- "sayIt": 3 objects {"tr": Turkish description of a real-life situation telling the learner what to say (imperative, max 12 words), "en": a natural English line that uses the item}
- "examples": 2 new natural English sentences using the item (different contexts)
- "natural": 1 object {"good": natural sentence using the item, "bad": a typical unnatural/wrong version a Turkish speaker might say, "whyTr": one short Turkish sentence explaining the difference}
- "collocation": 1 object {"prompt": an English phrase/sentence with "___" where a partner word of the item goes (or where the item goes), "options": 3 single words or short phrases (one correct), "answer": the correct option, "whyTr": short Turkish note}
- "errorHunt": 1 object {"wrong": a sentence where the item is used wrongly (wrong form, wrong partner word, or wrong meaning), "right": the corrected sentence, "whyTr": short Turkish explanation}

Return ONLY JSON: {"items": {"<id>": {"sayIt": [...], "examples": [...], "natural": [...], "collocation": [...], "errorHunt": [...]}}}
