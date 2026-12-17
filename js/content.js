/* =====================================================================
   Spot the Phish · Content
   ---------------------------------------------------------------------
   Every person, company and address here is fictional. Addresses use
   only reserved domains (RFC 2606 / RFC 6761): .example, .test and
   example.com, so nothing here can ever reach a real site or brand.
   Harborview Credit Union's own domain is harborview.example.

   Email bodies are arrays of paragraphs. Inline markup:
     {{link:N}}           the email's Nth link
     {{tell:key|text}}    text that is highlighted as a tell after answering
   ===================================================================== */
(function (global) {
  'use strict';

  var TELLS = {
    sender: 'Sender address',
    urgency: 'Urgency or pressure',
    link: 'A link that doesn’t match',
    attachment: 'An unexpected attachment',
    request: 'A request for a login or payment'
  };

  var EMAILS = [
    {
      id: 'huddle',
      fromName: 'Priya Shah',
      fromAddr: 'priya.shah@harborview.example',
      time: '9:05 AM',
      subject: 'Notes from this morning’s huddle',
      preview: 'As promised at the huddle, here are the notes, including the new cash-drawer steps.',
      body: [
        'Morning all,',
        'As promised at the huddle, here are the notes, including the new cash-drawer count steps. Nothing to sign or send back. Please read them before Thursday’s shift.',
        'Thanks,<br>Priya'
      ],
      links: [],
      attachments: [{ name: 'Huddle_notes_Tuesday.docx', size: '48 KB' }],
      phish: false,
      tells: [],
      safeReasons: [
        'It’s from a colleague you know, at a real <span class="stp-mono">@harborview.example</span> address.',
        'You were expecting it: Priya said at the huddle she’d send the notes.',
        'The attachment is an ordinary document, and nothing asks you to sign in, pay or hurry.'
      ],
      takeaway: 'Attachments aren’t bad on their own. Expected file, known sender, no strange request: that’s normal work. If it had come out of nowhere, a quick chat message to Priya would settle it.'
    },
    {
      id: 'signin',
      fromName: 'Harborview Security',
      fromAddr: 'alerts@harborview.example.account-verify.test',
      time: '8:47 AM',
      subject: 'Unusual sign-in to your account',
      preview: 'We blocked a sign-in attempt from a new device. Verify your identity within 24 hours.',
      body: [
        'We blocked a sign-in attempt to your Harborview account from a new device.',
        'Device: Unknown<br>Location: Unknown',
        'If this wasn’t you, {{tell:urgency|verify your identity within 24 hours or your account will be suspended}}.',
        '{{link:0}}',
        'Harborview Security Team'
      ],
      links: [{ text: 'Review activity', href: 'https://harborview.example.account-verify.test/verify', button: true }],
      attachments: [],
      phish: true,
      tells: [
        { key: 'sender', note: 'The address starts with harborview.example, but the real domain is the end of it: <span class="stp-mono">account-verify.test</span>.' },
        { key: 'urgency', note: '24 hours or your account is suspended. Real security alerts don’t threaten you.' },
        { key: 'link', note: 'Review activity goes to <span class="stp-mono">account-verify.test</span>, not to Harborview.' },
        { key: 'request', note: '“Verify your identity” means “type your password into our page”.' }
      ],
      takeaway: 'Read the domain from the right. Everything before <span class="stp-mono">account-verify.test</span> is decoration.'
    },
    {
      id: 'giftcards',
      fromName: 'Daniel Okafor',
      fromAddr: 'daniel.okafor.ceo@example.com',
      time: '8:40 AM',
      subject: 'Quick favor',
      preview: 'Are you at your desk? I’m between meetings and need a favor for a member event.',
      body: [
        'Hi, are you at your desk? {{tell:urgency|I’m between meetings}} and need a favor for a member appreciation event.',
        'Please {{tell:request|pick up 5 gift cards ($100 each) on your way in and send me photos of the codes}}. I’ll pay you back today.',
        '{{tell:urgency|Please keep this between us}} until the event. I want it to be a surprise.',
        'Daniel<br>Sent from my phone'
      ],
      links: [],
      attachments: [],
      phish: true,
      tells: [
        { key: 'sender', note: 'Daniel Okafor is our CEO, but this is a personal <span class="stp-mono">example.com</span> address, not <span class="stp-mono">@harborview.example</span>.' },
        { key: 'urgency', note: '“Between meetings”, “today” and “keep this between us” all discourage you from checking.' },
        { key: 'request', note: 'Gift card codes are like cash: once sent, the money is gone and can’t be traced.' }
      ],
      takeaway: 'No link, no attachment, still phishing. When a senior name asks for money, call their office on a number you already know.'
    },
    {
      id: 'benefits',
      fromName: 'Harborview People Team',
      fromAddr: 'people@harborview.example',
      time: '8:14 AM',
      subject: 'Open enrollment closes Friday',
      preview: 'Open enrollment for next year’s health and dental plans closes this Friday at 5 PM.',
      body: [
        'Hi team,',
        'Open enrollment for next year’s health and dental plans closes this Friday at 5 PM. If you don’t want to change anything, you don’t need to do anything.',
        'To compare plans, open {{link:0}}.',
        'Questions? Call the People Team on extension 4410.',
        'Harborview People Team'
      ],
      links: [{ text: 'the benefits page on the intranet', href: 'https://intranet.harborview.example/benefits' }],
      attachments: [],
      phish: false,
      tells: [],
      safeReasons: [
        'The sender address ends in <span class="stp-mono">@harborview.example</span>.',
        'The link goes where it says: <span class="stp-mono">intranet.harborview.example</span>.',
        'There’s a deadline, but no pressure: doing nothing is fine. It offers a phone extension instead of asking you to sign in.'
      ],
      takeaway: 'A deadline alone doesn’t make an email phishing. Check the other tells before you decide.'
    },
    {
      id: 'mailbox',
      fromName: 'IT Service Desk',
      fromAddr: 'servicedesk@harborview-support.test',
      time: '7:58 AM',
      subject: 'Action required: mailbox storage full',
      preview: 'Your mailbox has reached 99% of its storage limit. You will stop receiving messages in 2 hours.',
      body: [
        'Your mailbox has reached 99% of its storage limit. {{tell:urgency|You will stop receiving messages in 2 hours.}}',
        'To keep your mailbox active, {{tell:request|sign in and restore storage now}}:',
        '{{link:0}}',
        'IT Service Desk'
      ],
      links: [{ text: 'https://mail.harborview.example/storage', href: 'https://harborview-mailbox.test/signin?user=staff' }],
      attachments: [],
      phish: true,
      tells: [
        { key: 'sender', note: 'The address ends in <span class="stp-mono">harborview-support.test</span>. Our IT team writes from <span class="stp-mono">@harborview.example</span>.' },
        { key: 'urgency', note: '“In 2 hours” is there to rush you.' },
        { key: 'link', note: 'The link text shows a Harborview address, but it really goes to <span class="stp-mono">harborview-mailbox.test</span>.' },
        { key: 'request', note: 'It asks you to sign in from a link in an email.' }
      ],
      takeaway: 'A link can display one address and go to another. Always check the real one.'
    },
    {
      id: 'docsign',
      fromName: 'SignPoint',
      fromAddr: 'no-reply@signpoint-docs.test',
      time: 'Yesterday',
      subject: 'You have 1 document waiting: Member loan agreement',
      preview: 'A document has been shared with you for review and signature. Please review before end of day.',
      body: [
        'A document has been shared with you for review and signature.',
        '<b>Member loan agreement</b> · 3 pages',
        '{{tell:urgency|Please review before end of day.}} Open the attachment and {{tell:request|sign in with your Harborview email}} to view it.',
        'SignPoint · Secure document delivery'
      ],
      links: [],
      attachments: [{ name: 'Loan_Agreement_0419.pdf.html', size: '2 KB', tell: true }],
      phish: true,
      tells: [
        { key: 'sender', note: 'SignPoint isn’t a service Harborview uses, and <span class="stp-mono">signpoint-docs.test</span> isn’t our domain.' },
        { key: 'urgency', note: '“Before end of day” with no name or reason behind it.' },
        { key: 'attachment', note: 'You weren’t expecting it, and the file ends in .html. It’s a web page pretending to be a PDF.' },
        { key: 'request', note: 'Opening it leads to a page that asks for your Harborview sign-in.' }
      ],
      takeaway: 'Ask “was I expecting this?” before opening any attachment, and read the whole file name.'
    },
    {
      id: 'payroll',
      fromName: 'Harborview Payroll',
      fromAddr: 'payroll@harb0rview.example',
      time: 'Yesterday',
      subject: 'Confirm your direct deposit before Friday’s payroll',
      preview: 'We’re moving to a new payroll system. Confirm your direct deposit details by 5 PM today.',
      body: [
        'Hello,',
        'We’re moving to a new payroll system. To make sure you’re paid on Friday, {{tell:request|confirm your direct deposit details}} {{tell:urgency|by 5 PM today}}.',
        '{{link:0}}',
        '{{tell:urgency|Employees who don’t confirm may see a delay in pay.}}',
        'Harborview Payroll'
      ],
      links: [{ text: 'Confirm direct deposit', href: 'https://harb0rview.example/payroll/confirm', button: true }],
      attachments: [],
      phish: true,
      tells: [
        { key: 'sender', note: 'Look closely: <span class="stp-mono">harb0rview.example</span> has a zero where the “o” should be.' },
        { key: 'urgency', note: '“By 5 PM today” and a threat to your pay.' },
        { key: 'link', note: 'The button goes to the same lookalike domain, <span class="stp-mono">harb0rview.example</span>.' },
        { key: 'request', note: 'It asks for your bank details. Payroll changes go through the People Team in person or by phone.' }
      ],
      takeaway: 'Lookalike domains are easy to miss when you’re busy. Read the address letter by letter when money is involved.'
    },
    {
      id: 'parking',
      fromName: 'Harborview Facilities',
      fromAddr: 'facilities@harborview.example',
      time: 'Mon',
      subject: 'Lot B resurfacing next Tuesday',
      preview: 'Lot B behind the Eastside branch will be closed next Tuesday from 6 AM to 4 PM.',
      body: [
        'Hi everyone,',
        'Lot B behind the Eastside branch will be closed next Tuesday from 6 AM to 4 PM for resurfacing. Please park in Lot A or the public garage on Pier Street. The garage will accept your staff badge at the exit.',
        'There’s a map on {{link:0}}.',
        'Thanks for your patience,<br>Facilities'
      ],
      links: [{ text: 'the Facilities page', href: 'https://intranet.harborview.example/facilities/parking' }],
      attachments: [],
      phish: false,
      tells: [],
      safeReasons: [
        'The sender address ends in <span class="stp-mono">@harborview.example</span>.',
        'The link goes to <span class="stp-mono">intranet.harborview.example</span>, as you’d expect.',
        'It shares information and asks for nothing: no sign-in, no payment, no rush.'
      ],
      takeaway: 'Most of your email is like this one. The aim isn’t to distrust everything, it’s to notice when the tells show up.'
    }
  ];

  var QUIZ = [
    {
      id: 'q1-sender',
      question: 'An email’s display name says “Harborview Payroll”, but the address is payroll@harborview-pay.test. What does that tell you?',
      options: [
        'It’s safe, because the name matches our payroll team.',
        'It came from outside Harborview, so treat it as suspicious.',
        'It’s safe as long as the logo looks right.',
        'It must be from a new payroll partner.'
      ],
      correct: 1,
      right: 'Anyone can type any display name, and logos are easy to copy. The address is what counts, and ours end in @harborview.example.',
      wrong: 'Display names and logos are easy to fake. The address ends in harborview-pay.test, which isn’t ours, so treat it as suspicious.'
    },
    {
      id: 'q2-link',
      question: 'On your work phone, how can you see where a link really goes before you open it?',
      options: [
        'Tap it once and look at the page that opens.',
        'Read the link text carefully.',
        'Press and hold the link until its real address appears.',
        'Forward the email to yourself and open it there.'
      ],
      correct: 2,
      right: 'Pressing and holding shows the real address without opening the page. On a laptop, rest your pointer on the link instead.',
      wrong: 'Link text can say anything, and opening the page is the risk you’re trying to avoid. Press and hold the link to see its real address first.'
    },
    {
      id: 'q3-urgency',
      question: 'A message says: “Your account will be closed today unless you act now.” What’s the best first move?',
      options: [
        'Act quickly so you don’t lose access.',
        'Reply to the sender and ask if it’s real.',
        'Forward it to your team so they’re warned too.',
        'Slow down and check the message for other tells before doing anything.'
      ],
      correct: 3,
      right: 'Pressure is a tell on its own. A real deadline survives a 5-minute check.',
      wrong: 'Replying goes straight to the sender, who will say yes, and forwarding spreads the email. Slow down and check for other tells, then report it.'
    },
    {
      id: 'q4-attachment',
      question: 'Priya, a colleague you know, sends “Scan_0342.zip” with no message. You weren’t expecting anything. What should you do?',
      options: [
        'Check with Priya another way, such as a call or chat message, before you open it.',
        'Open it, since it’s from Priya’s real address.',
        'Reply to the email and ask if she sent it.',
        'Open it on your phone instead of your laptop.'
      ],
      correct: 0,
      right: 'Accounts do get taken over, so a known address isn’t proof. A quick call or chat message settles it.',
      wrong: 'If Priya’s account has been taken over, the attacker reads your reply and the file is just as risky on a phone. Check with her another way first.'
    },
    {
      id: 'q5-domain',
      question: 'A link’s real address is https://harborview.example.secure-login.test/verify. Whose website is it?',
      options: [
        'Harborview’s, because it starts with harborview.example.',
        'secure-login.test’s. The real domain is the last part before the first single slash.',
        'Nobody’s. It’s a typing mistake.',
        'Harborview’s, because it starts with https.'
      ],
      correct: 1,
      right: 'Read the domain from the right, ending at the first single slash. Whoever owns secure-login.test can put anything to the left of it.',
      wrong: 'The real domain is the end of the address, right before the first single slash: secure-login.test. https only means the connection is encrypted, not that the site is ours.'
    },
    {
      id: 'q6-clicked',
      question: 'You clicked a link and typed your password, then noticed the address was wrong. What now?',
      options: [
        'Close the page and wait to see if anything strange happens.',
        'Delete the email so nobody else falls for it.',
        'Report it right away and change your password with IT’s help.',
        'Change your password next time you’re prompted.'
      ],
      correct: 2,
      right: 'Speed matters more than embarrassment. Reporting fast lets the security team lock things down before anyone uses your password.',
      wrong: 'Waiting gives the attacker time to use your password, and deleting the email hides it from the people who can help. Report it straight away and change your password with IT.'
    }
  ];

  global.CONTENT = { TELLS: TELLS, EMAILS: EMAILS, QUIZ: QUIZ };
})(window);
