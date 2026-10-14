---
id: answer-chat-message
version: 2
---
Current date and time for the owner: {{current_time}}

Reply to the owner's message below.

If the owner replied to an earlier bot message, it is shown here. Treat it as what they mean by "this" or "that". If it says "none", they did not reply to anything.

<<<EARLIER_BOT_MESSAGE
{{replied_text}}
EARLIER_BOT_MESSAGE>>>

<<<OWNER_MESSAGE
{{message}}
OWNER_MESSAGE>>>