const reviewFirebaseConfig = {
    apiKey: "AIzaSyBS__oDn1BoIBG8TiYQks6mFwQd9sBFn_Q",
    authDomain: "somtam-da7ab.firebaseapp.com",
    databaseURL: "https://somtam-da7ab-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "somtam-da7ab",
    storageBucket: "somtam-da7ab.appspot.com",
    messagingSenderId: "388718531258",
    appId: "1:388718531258:web:f673d147f1c3357d4ea883"
};

if (!firebase.apps.length) firebase.initializeApp(reviewFirebaseConfig);

const reviewRef = firebase.database().ref('reviews');
const reviewPicker = document.getElementById('ratingPicker');
const reviewForm = document.getElementById('reviewForm');
const reviewMessage = document.getElementById('reviewMessage');
const reviewSubmit = document.getElementById('submitReview');
let selectedReviewRating = 0;

reviewPicker.addEventListener('click', event => {
    const button = event.target.closest('[data-rating]');
    if (!button) return;
    selectedReviewRating = Number(button.dataset.rating);
    reviewPicker.querySelectorAll('[data-rating]').forEach(star => {
        const active = Number(star.dataset.rating) <= selectedReviewRating;
        star.classList.toggle('selected', active);
        star.setAttribute('aria-pressed', String(Number(star.dataset.rating) === selectedReviewRating));
    });
    reviewSubmit.disabled = false;
    reviewMessage.textContent = '';
});

reviewRef.orderByChild('timestamp').limitToLast(100).on('value', snapshot => {
    const reviews = [];
    snapshot.forEach(child => {
        const review = child.val();
        if (review && Number(review.rating) >= 1 && Number(review.rating) <= 5) {
            reviews.push({ id: child.key, ...review });
        }
    });
    reviews.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
    renderReviews(reviews);
}, error => {
    const root = document.getElementById('reviewsList');
    root.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'reviews-empty';
    empty.textContent = 'ยังโหลดรีวิวไม่ได้ กรุณาลองใหม่อีกครั้ง';
    root.append(empty);
    console.warn('Could not read reviews', error);
});

reviewForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (selectedReviewRating < 1 || selectedReviewRating > 5) return;
    reviewSubmit.disabled = true;
    reviewMessage.textContent = 'กำลังส่งรีวิว…';
    const review = {
        name: document.getElementById('reviewName').value.trim().slice(0, 40) || 'ลูกค้าร้านสมดี',
        rating: selectedReviewRating,
        comment: document.getElementById('reviewComment').value.trim().slice(0, 500),
        timestamp: firebase.database.ServerValue.TIMESTAMP
    };
    try {
        await reviewRef.push().set(review);
        reviewForm.reset();
        selectedReviewRating = 0;
        reviewPicker.querySelectorAll('[data-rating]').forEach(star => {
            star.classList.remove('selected');
            star.setAttribute('aria-pressed', 'false');
        });
        reviewMessage.textContent = 'ขอบคุณสำหรับคะแนนและรีวิวค่ะ';
    } catch (error) {
        reviewMessage.textContent = 'ส่งรีวิวไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
        console.warn('Could not submit review', error);
    } finally {
        reviewSubmit.disabled = selectedReviewRating === 0;
    }
});

function renderReviews(reviews) {
    const average = reviews.length
        ? reviews.reduce((sum, review) => sum + Number(review.rating), 0) / reviews.length
        : 0;
    document.getElementById('averageRating').textContent = reviews.length ? average.toFixed(1) : '—';
    document.getElementById('ratingStars').textContent = reviews.length
        ? '★'.repeat(Math.round(average)) + '☆'.repeat(5 - Math.round(average))
        : '☆☆☆☆☆';
    document.getElementById('reviewCount').textContent = reviews.length
        ? `${reviews.length.toLocaleString('th-TH')} รีวิว`
        : 'ยังไม่มีรีวิว';

    const root = document.getElementById('reviewsList');
    root.replaceChildren();
    if (!reviews.length) {
        const empty = document.createElement('p');
        empty.className = 'reviews-empty';
        empty.textContent = 'ยังไม่มีรีวิว มาเป็นคนแรกที่ให้คะแนนร้านเราได้เลย';
        root.append(empty);
        return;
    }

    reviews.slice(0, 20).forEach(review => {
        const card = document.createElement('article');
        card.className = 'review-card';
        const top = document.createElement('div');
        top.className = 'review-card-top';
        const name = document.createElement('strong');
        name.textContent = review.name || 'ลูกค้าร้านสมดี';
        const stars = document.createElement('span');
        stars.className = 'review-stars';
        stars.textContent = '★'.repeat(Number(review.rating)) + '☆'.repeat(5 - Number(review.rating));
        top.append(name, stars);
        card.append(top);

        if (review.comment) {
            const comment = document.createElement('p');
            comment.textContent = review.comment;
            card.append(comment);
        }
        if (Number(review.timestamp)) {
            const date = document.createElement('time');
            date.className = 'review-date';
            date.dateTime = new Date(Number(review.timestamp)).toISOString();
            date.textContent = new Date(Number(review.timestamp)).toLocaleDateString('th-TH', {
                timeZone: 'Asia/Bangkok', year: 'numeric', month: 'short', day: 'numeric'
            });
            card.append(date);
        }
        root.append(card);
    });
}
