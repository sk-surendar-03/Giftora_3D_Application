// Policy content for JAS 3D PRINTING (India). Plain paragraphs; PolicyPage renders them.
// Business facts used here come from the website itself (made-to-order products, free shipping over ₹999 across India,
// UPI / cards / netbanking, the Contact page and its 24-business-hour reply time). Change the text here and redeploy.

export const BUSINESS_NAME = 'JAS 3D PRINTING'
export const POLICIES_UPDATED = '4 December 2026'

export const POLICIES = {
  'shipping-delivery': {
    path: '/shipping-delivery',
    eyebrow: 'Policies',
    title: 'Shipping & Delivery',
    intro: `How orders placed with ${BUSINESS_NAME} are made, packed and delivered.`,
    sections: [
      {
        heading: 'Made to order',
        body: [
          'Every item is 3D printed after you place your order, so nothing is taken from ready stock. Your order goes through two stages: production, then shipping.',
          'Most orders are ready to ship within about 3 days of confirmation. Large, multi-colour or high-detail items, such as lithophane lamps, and busy periods can take longer. If your order will take longer than usual, we will tell you.',
        ],
      },
      {
        heading: 'Where we deliver',
        body: ['We deliver across India to any address that a courier can reach. We do not ship outside India at the moment.'],
      },
      {
        heading: 'Delivery time',
        body: [
          'After dispatch, delivery usually takes 3 to 7 working days, depending on your city and the courier. Remote locations can take longer.',
          'These are estimates, not guarantees. Delays caused by couriers, weather, strikes or incorrect addresses are outside our control.',
        ],
      },
      {
        heading: 'Shipping charges',
        body: [
          'Shipping is free on orders above ₹999 across India. For smaller orders, the shipping charge is shown at checkout before you pay, so there are no surprises.',
        ],
      },
      {
        heading: 'Tracking your order',
        body: ['You can follow your order at any time from My Orders after you log in, or on the Track Order page. The status moves from Pending to Processing, Shipped and Delivered.'],
      },
      {
        heading: 'Delivery address',
        body: [
          'Please check your address, pincode and phone number before you pay. The courier calls the number you give. If a parcel comes back to us because of a wrong address or because nobody could be reached, we will contact you, and re-sending it may cost an extra shipping charge.',
        ],
      },
      {
        heading: 'Delayed, lost or damaged parcels',
        body: [
          'Please check the parcel when it arrives. If the box is badly damaged, take photos or a short video while opening it.',
          'If your parcel is delayed by more than 7 days past the estimate, is lost, or arrives damaged, contact us within 48 hours of delivery (or of the expected delivery date). We will look into it with the courier and either re-make and re-send the item or refund you, as explained in our Returns & Refunds policy.',
        ],
      },
      {
        heading: 'Contact',
        body: ['For anything about your delivery, use our Contact page and quote your order number. We reply within 24 business hours.'],
      },
    ],
  },

  'returns-refunds': {
    path: '/returns-refunds',
    eyebrow: 'Policies',
    title: 'Returns & Refunds',
    intro: `How cancellations, replacements and refunds work at ${BUSINESS_NAME}.`,
    sections: [
      {
        heading: 'Why returns are limited',
        body: [
          'Almost everything we sell is made for you, with your name, text, photo or design. A personalised item cannot be resold, so we cannot accept a return or give a refund just because you changed your mind or made a mistake in the text, spelling, colour or size you entered.',
          'Please check the 3D preview and your details carefully before you order. The preview is a close guide, but 3D printing can differ slightly from the screen in colour shade, surface finish and fine detail. Small differences like these are normal and are not a defect.',
        ],
      },
      {
        heading: 'Cancelling an order',
        body: [
          'You can cancel for a full refund until your order moves to Processing, which is when production starts. Contact us as soon as possible with your order number.',
          'After production has started, we cannot cancel, because the item is already being made for you.',
        ],
      },
      {
        heading: 'When we replace or refund',
        body: [
          'We will replace the item, or refund you if a replacement is not possible, in these cases: the item arrives damaged, it has a printing defect (for example it is broken, warped or clearly incomplete), or it is not what you ordered (wrong item, or text or design different from what you confirmed).',
        ],
      },
      {
        heading: 'How to report a problem',
        body: [
          'Contact us through the Contact page within 48 hours of delivery. Send your order number, clear photos of the item and the packaging, and a short description of the problem. For a damaged parcel, an unboxing video helps a lot.',
          'We will review it and reply within 24 business hours. We may ask for more photos. If your claim is accepted, we will arrange the replacement or refund. You do not need to ship the item back unless we ask you to, and in that case we will pay the return shipping.',
        ],
      },
      {
        heading: 'What is not covered',
        body: [
          'We do not replace or refund for: mistakes in the details you entered, change of mind, small differences in colour or finish, damage after delivery (misuse, heat, drops), or problems reported after 48 hours.',
          'Lithophane lamps are made from the photo you upload. A photo that is blurry, dark or low resolution will give a less clear lamp. That is a limit of the photo and not a defect.',
        ],
      },
      {
        heading: 'Refunds',
        body: [
          'A refund goes back to the same method you paid with, such as UPI, card or netbanking. Once we approve it, it is usually processed within 5 to 7 working days. Your bank can take a few more days to show it.',
          'Shipping charges are refunded only if the problem was our mistake or the order was cancelled before shipping.',
        ],
      },
      {
        heading: 'Contact',
        body: ['Questions about a return, replacement or refund? Use our Contact page. We reply within 24 business hours.'],
      },
    ],
  },

  'privacy-policy': {
    path: '/privacy-policy',
    eyebrow: 'Policies',
    title: 'Privacy Policy',
    intro: `How ${BUSINESS_NAME} collects, uses and protects your personal information when you use this website.`,
    sections: [
      {
        heading: 'What we collect',
        body: [
          'Account details: your name, email address and phone number, and your password (stored only in scrambled form, never as readable text).',
          'Order details: your delivery addresses, the items you order, and the details of payment (such as whether it was paid). We do not store your full card number, CVV or UPI PIN.',
          'Your designs: the text, colours and settings you choose in our 3D studios, and the photos you upload for lithophane lamps.',
          'Messages: what you write in the Contact form, with your name, email and phone number.',
          'Referrals: your personal referral code, the referral code you used when you signed up, and which friends you referred.',
        ],
      },
      {
        heading: 'Why we use it',
        body: [
          'We use your information to create your account and verify your email, make and deliver your order, keep you updated about it, answer your questions, prevent fraud and misuse, and keep the website working.',
          'Photos and designs are used only to make your product. We do not use your photos for advertising or show them to other customers.',
          'We do not sell your personal information.',
        ],
      },
      {
        heading: 'Who we share it with',
        body: [
          'We share only what is needed with the companies that help us serve you: courier partners (your name, address and phone number, to deliver), payment providers (to take and confirm payment), and the email service that sends our verification and order messages.',
          'If you refer a friend, they never see your details, and you only see their first name and the first letter of their last name. We do not share your phone number, email or address with other customers.',
          'We may also share information when the law requires it, or to protect our rights or prevent fraud.',
        ],
      },
      {
        heading: 'Cookies and browser storage',
        body: [
          'We use your browser’s storage to keep you logged in, remember your cart and wishlist, and save your unfinished designs on your device. These are needed for the site to work.',
          'We do not use advertising trackers or analytics tools on this website. Our pages load fonts from Google Fonts, which means your browser contacts Google to fetch them.',
          'You can clear this data at any time in your browser settings. If you do, you will be logged out and unfinished designs on that device will be lost.',
        ],
      },
      {
        heading: 'How long we keep it',
        body: [
          'We keep your account and order records for as long as your account is open and as long as the law requires us to keep business and tax records.',
          'Designs and photos that are not part of an order are deleted automatically from our server after 14 days. Designs that were ordered are kept with the order.',
        ],
      },
      {
        heading: 'How we protect it',
        body: [
          'Passwords are stored in scrambled form, the website uses an encrypted (HTTPS) connection, and access to customer data is limited to the people who need it to run the business. No online system is completely risk free, but we take reasonable steps to protect your information.',
        ],
      },
      {
        heading: 'Your choices and rights',
        body: [
          'You can ask us to show you the information we hold about you, correct it, or delete your account and data. Some records, such as completed orders, may have to be kept for legal and tax reasons.',
          'To make a request, use our Contact page from the email address linked to your account. We will reply within 24 business hours and complete it within a reasonable time.',
          'This policy follows the Information Technology Act, 2000 and the Digital Personal Data Protection Act, 2023 of India.',
        ],
      },
      {
        heading: 'Children',
        body: ['This website is meant for adults. If you are under 18, please use it with a parent or guardian, who will be responsible for the order.'],
      },
      {
        heading: 'Changes and contact',
        body: [
          'If we change this policy, we will post the new version on this page with a new date. Questions about privacy can be sent through our Contact page.',
        ],
      },
    ],
  },

  'terms-of-service': {
    path: '/terms-of-service',
    eyebrow: 'Policies',
    title: 'Terms of Service',
    intro: `The conditions for using the ${BUSINESS_NAME} website and placing orders with us.`,
    sections: [
      {
        heading: 'Agreeing to these terms',
        body: [
          `By using this website or placing an order, you agree to these terms and to our Shipping & Delivery, Returns & Refunds and Privacy policies. The website is run by ${BUSINESS_NAME}, India. If you do not agree, please do not use the website.`,
        ],
      },
      {
        heading: 'Your account',
        body: [
          'You need an account to order. Give correct details, keep your password private, and tell us if you think someone else is using your account. You are responsible for everything done through your account.',
        ],
      },
      {
        heading: 'Orders and prices',
        body: [
          'All prices are in Indian rupees (₹) and include the taxes shown at checkout. The final price, with any shipping charge, is shown before you pay.',
          'An order is confirmed when payment succeeds or we confirm it. We may refuse or cancel an order, with a full refund, if there is a pricing or stock error, we cannot make the design, the details look fraudulent, or we cannot deliver to your address.',
        ],
      },
      {
        heading: 'Personalised products',
        body: [
          'You are responsible for the text, photos and designs you enter, including spelling, spacing and quality of the photo. We make the item as you confirmed it.',
          'The 3D preview is a close guide, not an exact picture. Colours, finish and fine detail can differ slightly in the real item.',
        ],
      },
      {
        heading: 'What you may not upload or order',
        body: [
          'Do not upload or order anything that is illegal, hateful, abusive, obscene or threatening, that shows or targets a person without their permission, or that you have no right to use, such as another person’s photo, logo, brand or artwork.',
          'You confirm that you own, or have permission to use, every photo and design you submit. We may refuse or cancel an order that breaks these rules, and we may report illegal content.',
        ],
      },
      {
        heading: 'Reward credits, wallet and referrals',
        body: [
          'You earn reward credits on orders, as shown on the Wallet page. Credits are for use on this website only, have no cash value, and cannot be withdrawn or transferred. Credits from an order become available after it is delivered. If an order is cancelled or returned, its credits are removed, and any wallet money you used on it is returned to your wallet.',
          'Wallet money, made by converting credits, can pay for part of an order, up to the limit shown at checkout.',
          'If you refer a friend, you and your friend each earn the credits shown on the Refer & Earn page once your friend\u2019s first order, of at least the minimum value shown there, has been delivered. Only new customers qualify, and referring yourself, or someone with your phone number or delivery address, does not earn rewards.',
          'We may change the reward amounts and rules at any time for future orders, and may cancel credits earned through misuse, fake accounts or returned orders.',
        ],
      },
      {
        heading: 'Payments',
        body: [
          'We accept the payment methods shown at checkout, such as UPI, cards and netbanking. Payments are handled by secure payment providers. We do not see or store your full card details.',
        ],
      },
      {
        heading: 'Delivery, returns and refunds',
        body: [
          'Making, shipping and delivery are explained on the Shipping & Delivery page. Cancellations, replacements and refunds are explained on the Returns & Refunds page. Because items are made to order, returns are limited as described there.',
        ],
      },
      {
        heading: 'Ownership of content',
        body: [
          `The website, its design, the 3D studios, text, logos and the ${BUSINESS_NAME} name belong to us or our licensors. Please do not copy or reuse them without permission.`,
          'Your photos and designs stay yours. You allow us to use them only to make and deliver your order.',
        ],
      },
      {
        heading: 'Safe use of products',
        body: [
          'Our products are 3D printed decorative and gift items. Lithophane lamps use an electric light source. Follow the instructions given with the product, keep it away from water and heat, and keep small parts away from young children.',
        ],
      },
      {
        heading: 'Limit of our responsibility',
        body: [
          'We work to keep the website and products accurate and available, but the website is provided as it is and may sometimes be unavailable. To the extent the law allows, our responsibility for any order is limited to the amount you paid for that order. We are not responsible for indirect losses or for delays caused by events outside our control, such as courier delays, natural events or power or internet failures.',
          'Nothing in these terms limits your rights under Indian consumer protection law.',
        ],
      },
      {
        heading: 'Governing law',
        body: ['These terms are governed by the laws of India. Any dispute that cannot be settled by talking to us first will be handled by the competent courts in India.'],
      },
      {
        heading: 'Changes and contact',
        body: [
          'We may update these terms from time to time. The new version applies from the date shown on this page, and orders already placed stay under the terms that applied when you ordered.',
          'For any question, use our Contact page. We reply within 24 business hours.',
        ],
      },
    ],
  },
}
