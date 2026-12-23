import Joi from "joi";
import express from "express";
import compression from "compression";
import fs from "fs/promises";
import dotenv from "dotenv";
import env from "env-var";

const MIN_TITLE_LEN = 3;
const MAX_TITLE_LEN = 100;
const MIN_AUTHOR_LEN = 3;
const MAX_AUTHOR_LEN = 50;
const EXACT_ISBN_LEN = 13;
const MIN_TAGS_NUMBER = 1;
const MIN_TAG_LEN = 3;
const MAX_TAG_LEN = 30;
const MIN_SUMMARY_LEN = 2;
const MIN_SCORE = 1;
const MAX_SCORE = 5;
const MIN_ARR_LEN = 1;
const BOOKS_FILENAME_PATH = "./books.json";
const ENCODING_DATA_TYPE = "UTF-8";
const ValidStautses = Object.freeze({
    Available: "available",
    Borrowed: "borrowed",
    Lost: "lost",
});
const WordsPerGenre = Object.freeze({
    Action: "act",
    Adventure: "adventure",
    Comedy: "laugh",
    Crime: "crime",
    Mystery: "mysterious",
    Fantasy: "fantasy",
    Horror: "horror",
    Superhero: "superhero",
    Romance: "Romantic",
    Biography: "real",
});
const EnvironmentVariableNames = Object.freeze({
    PORT: "PORT",
});
const ValidUrlAddresses = Object.freeze({
    Books: "/books",
    GetAuthor: "/books/author/:author",
    GetPublicationYear: "/books/year/:year",
    GetGenre: "/books/genre/:genre",
    GetAvailable: "/books/available",
    GetBorrowed: "/books/borrowed",
    GetLost: "/books/lost",
    BooksIsbn: "/books/:isbn",
    PutRate: "/books/:isbn/rate",
    PutAddRate: "/books/:isbn/rate/addRate",
    PutUpdateRate: "/books/:isbn/rate/updateRate",
    General: "/{*splat}",
});
const HttpResCodes = Object.freeze({
    Accepted: 202,
    BadRequest: 400,
    NotFound: 404,
    Conflict: 409,
    InternalServerError: 500,
});

const getConfig = () => {
    const environmentVariables = dotenv.config();

    return environmentVariables.parsed;
};

const getBooks = async () => {
    try {
        const books = await fs.readFile(BOOKS_FILENAME_PATH, ENCODING_DATA_TYPE);

        return !books || books.length === 0 ? undefined : books;
    } catch (err) {
        return undefined;
    }
};

const saveBooks = async (res, books) => {
    try {
        await fs.writeFile(BOOKS_FILENAME_PATH, books);
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("500! Couldn't save books data in file");
    }

    return true;
};

const validateBooksArray = async (req, res) => {
    const originalBooksArray = await getBooks();

    const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

    if (allBooks.length === 0)
        return res
            .status(HttpResCodes.NotFound)
            .send("404! No books were created and so no book is currently available");

    return true;
};

const bookValidationMiddleware = async (req, res, schema) => {
    const book = await req.body;

    if (book === undefined) return res.status(HttpResCodes.BadRequest).send("400! No book was sent.");

    try {
        await schema.validateAsync(book);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send(`
            400! Some details on book are missing or invalid.
            All errors: ${err.details.map((detail) => detail.message)}
        `);
    }

    return true;
};

const bookExistenceValidationMiddleware = async (req, res) => {
    const book = req.body;

    const bookIsbn = book.isbn;

    const originalBooksArray = await getBooks();

    const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

    if (allBooks)
        if (await bookIsbnExist(allBooks, bookIsbn))
            return res
                .status(HttpResCodes.Conflict)
                .send("409! Book with same ISBN already exists. Insert a different book");

    return true;
};

const validateAuthorName = async (req, res, schema) => {
    const author = req.params.author;

    try {
        await schema.validateAsync(author);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send("400! Author name is invalid. Use a valid name");
    }

    return true;
};

const foundAuthorInBooks = async (req, res) => {
    const author = req.params.author;

    const allBooks = JSON.parse(await getBooks());

    if (!(await authorNameExists(allBooks, author)))
        return res.status(HttpResCodes.NotFound).send(`
            Author ${author} doesn't have any saved books in the list.
        `);

    return true;
};

const validateYear = async (req, res) => {
    const year = req.params.year;

    const yearValidationSubschema = Joi.number().integer().positive().required();

    try {
        await yearValidationSubschema.validateAsync(year);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send(`
            Year ${year} is invalid. Try a valid year.    
        `);
    }

    return true;
};

const yearExistsValidationMiddleware = async (req, res) => {
    const year = Number(req.params.year);

    const allBooks = JSON.parse(await getBooks());

    if (!(await publishedInYearExists(allBooks, year)))
        return res.status(HttpResCodes.NotFound).send(`
            404! No book in the list was released in the year ${year}
        `);

    return true;
};

const validateGenre = async (req, res, schema) => {
    const genre = req.params.genre;

    try {
        await schema.validateAsync(genre);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send(`
            40! Genre ${genre} is invalid. Insert a valid genre
        `);
    }

    return true;
};

const genreExistsValidationMiddleware = async (req, res) => {
    const genre = req.params.genre;

    const allBooks = JSON.parse(await getBooks());

    if (!(await bookInGenreExists(allBooks, genre)))
        return res.status(HttpResCodes.NotFound).send(`
            No book in genre ${genre} exists in the list
        `);

    return true;
};

const validateIsbn = async (req, res, schema) => {
    const isbn = req.params.isbn;

    if (!isbn || isbn === undefined) return res.status(HttpResCodes.BadRequest).send("400! No ISBN was given");

    try {
        await schema.validateAsync(isbn);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send("400! ISBN has a wrong format");
    }

    return true;
};

const isbnExistenceValidationMiddleware = async (req, res) => {
    const isbn = req.params.isbn;

    const allBooks = JSON.parse(await getBooks());

    if (!(await bookIsbnExist(allBooks, isbn)))
        return res.status(HttpResCodes.NotFound).send(`
            404! Can't do any operation on book since its ISBN doesn't exist in the list
        `);

    return true;
};

const ratingValidationMiddleware = async (req, res, schema) => {
    const rating = req.body;

    if (!rating || rating === undefined) return;

    try {
        await schema.validateAsync(rating);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send("400! Some details on book are missing or invalid.");
    }

    return true;
};

const newRatingValidationMiddleware = async (req, res) => {
    const rating = req.body;

    const isbn = req.params.isbn;

    const allBooks = JSON.parse(await getBooks());

    if (!(await bookIsbnExist(allBooks, isbn)))
        return res.status(HttpResCodes.NotFound).send("404! Couldn't find a book with matching ISBN");

    const book = await findMatchingBook(allBooks, isbn);

    const bookRatings = book.ratings;

    const user = rating.user;

    if (await foundUserRating(bookRatings, user))
        return res.status(HttpResCodes.Conflict).send("409! User already reviewed book");

    return true;
};

const updateRatingValidationMiddleware = async (req, res) => {
    const rating = req.body;

    const isbn = req.params.isbn;

    const allBooks = JSON.parse(await getBooks());

    if (!(await bookIsbnExist(allBooks, isbn))) return res.status(HttpResCodes.NotFound).send("404! Book wasn't found");

    const book = await findMatchingBook(allBooks, isbn);

    const bookRatings = book.ratings;

    const user = rating.user;

    if (!(await foundUserRating(bookRatings, user)))
        return res.status(HttpResCodes.NotFound).send("404! User didn't review the book yet");

    return true;
};

const authorNameExists = async (books, author) => {
    return (await books.find((book) => book.author === author)) !== undefined;
};

const allAuthorBooks = async (books, author) => {
    return await books.filter((book) => book.author === author);
};

const publishedInYearExists = async (books, year) => {
    return (
        (await books.find((book) => {
            const publishDate = new Date(book.publicationDate);

            const publishYear = publishDate.getFullYear();

            return publishYear === year;
        })) !== undefined
    );
};

const findAllYearBooks = async (books, year) => {
    return await books.filter((book) => {
        const publishDate = new Date(book.publicationDate);

        const publishYear = publishDate.getFullYear();

        return publishYear === year;
    });
};

const bookInGenreExists = async (books, genre) => {
    return (
        (await books.find(async (book) => {
            const tags = book.tags;

            return (
                (await tags.find((tag) => {
                    return tag.toLowerCase() === genre.toLowerCase();
                })) !== undefined
            );
        })) !== undefined
    );
};

const findBooksInGenre = async (books, genre) => {
    return await books.find(async (book) => {
        const tags = book.tags;

        return (
            (await tags.find((tag) => {
                return tag.toLowerCase() === genre.toLowerCase();
            })) !== undefined
        );
    });
};

const findAllAvailable = async (books) => {
    return await books.filter((book) => {
        if (book.status === ValidStautses.Available) return book;
    });
};

const findAllBorrowed = async (books) => {
    return await books.filter((book) => {
        if (book.status === ValidStautses.Borrowed) return book;
    });
};

const findAllLost = async (books) => {
    return await books.filter((book) => {
        if (book.status === ValidStautses.Lost) return book;
    });
};

const bookIsbnExist = async (books, isbn) => {
    return (await books.find((book) => book.isbn === isbn)) !== undefined;
};

const findMatchingBook = async (books, isbn) => {
    return await books.find((book) => book.isbn === isbn);
};

const updateAllBooks = async (books, book, isbn) => {
    return await books.map((curBook) => (curBook.isbn === isbn ? book : curBook));
};

const foundUserRating = async (ratings, user) => {
    return (await ratings.find((r) => r.user === user)) !== undefined;
};

const updateUserRating = async (ratings, rating) => {
    return await ratings.map((curRating) => {
        return curRating.user === rating.user ? rating : curRating;
    });
};

const findMatchingWord = (genre) => {
    const allOptionalGenres = Object.keys(WordsPerGenre);

    const matchingGenre = allOptionalGenres.find((gen) => gen.toLowerCase() === genre.toLowerCase());

    return WordsPerGenre[matchingGenre];
};

const wordExistsInSummary = (summary, word) => {
    return summary.split(" ").find((curWord) => curWord.toLowerCase() === word.toLowerCase()) !== undefined;
};

const allGenresInSummary = (genres, summary) => {
    const genresAfterFiltering = genres.filter((genre) => {
        const matchingWord = findMatchingWord(genre);

        return wordExistsInSummary(summary, matchingWord);
    });

    return genresAfterFiltering.length === genres.length;
};

const validateGenresInSummary = (value, helpers) => {
    const genres = value.tags;

    const summary = value.summary;

    if (!allGenresInSummary(genres, summary)) throw new Error("Not all genres appear on the array");

    return value;
};

const handleApp = async (app) => {
    app.use(compression());
    app.use(express.json());

    const titleSubschema = Joi.string()
        .pattern(/^[A-Za-z\s\-\.]+$/)
        .min(MIN_TITLE_LEN)
        .max(MAX_TITLE_LEN)
        .required();

    const authorSubschema = Joi.string()
        .pattern(/^[A-Za-z\s\-\.]+$/)
        .min(MIN_AUTHOR_LEN)
        .max(MAX_AUTHOR_LEN)
        .required();

    const isbnSubschema = Joi.string().alphanum().length(EXACT_ISBN_LEN).required();

    const publicationDateSubschema = Joi.date().required();

    const isAvailableSubschema = Joi.boolean().required();

    const tagSubschema = Joi.string()
        .pattern(/^[A-Za-z\s\-]+$/)
        .min(MIN_TAG_LEN)
        .max(MAX_TAG_LEN)
        .valid(...Object.keys(WordsPerGenre))
        .required();

    const tagsSubschema = Joi.array().items(tagSubschema).min(MIN_TAGS_NUMBER).unique().required();

    const summarySubschema = Joi.string().min(MIN_SUMMARY_LEN).required();

    const statusSubschema = Joi.string()
        .required()
        .when("isAvailable", {
            is: true,
            then: Joi.string().valid(ValidStautses.Available).required(),
        })
        .when("isAvailable", {
            is: false,
            then: Joi.string().valid(ValidStautses.Borrowed, ValidStautses.Lost).required(),
        });

    const ratingSubschema = Joi.object({
        user: Joi.string().email().required(),
        score: Joi.number().integer().min(MIN_SCORE).max(MAX_SCORE).required(),
    });

    const ratingsSubschema = Joi.array()
        .items(ratingSubschema.required())
        .unique((r1, r2) => r1.user === r2.user)
        .required();

    const borrowedBySubschema = Joi.string().email().when("isAvailable", {
        is: false,
        then: Joi.required(),
    });

    const booksSchema = Joi.object({
        title: titleSubschema,
        author: authorSubschema,
        isbn: isbnSubschema,
        publicationDate: publicationDateSubschema,
        isAvailable: isAvailableSubschema,
        tags: tagsSubschema,
        summary: summarySubschema,
        status: statusSubschema,
        ratings: ratingsSubschema,
        borrowedBy: borrowedBySubschema,
    })
        .custom(validateGenresInSummary, "Validating all genres in summary")
        .pattern(
            /(?s:.)/,
            Joi.alternatives().try(Joi.string(), Joi.number().integer(), Joi.array().min(MIN_ARR_LEN), Joi.boolean())
        );

    app.get(ValidUrlAddresses.Books, async (req, res) => {
        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        const booksData = allBooks.length === 0 ? "[]" : JSON.stringify(allBooks);

        res.status(HttpResCodes.Accepted).send(`List of all books: ${booksData}`);
    });

    app.all(ValidUrlAddresses.Books, async (req, res, next) => {
        const validatedBook = await bookValidationMiddleware(req, res, booksSchema);

        if (validatedBook !== true) return;

        const validatedInexistence = await bookExistenceValidationMiddleware(req, res);

        if (validatedInexistence === true) next();
    });

    app.post(ValidUrlAddresses.Books, async (req, res) => {
        const book = req.body;

        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        allBooks.push(book);

        await saveBooks(res, JSON.stringify(allBooks));

        res.status(HttpResCodes.Accepted).send(`List of all current books: ${JSON.stringify(allBooks)}`);
    });

    app.use(ValidUrlAddresses.Books, async (req, res, next) => {
        const booksCreated = await validateBooksArray(req, res);

        if (booksCreated === true) next();
    });

    app.use(ValidUrlAddresses.GetAuthor, async (req, res, next) => {
        const wasApproved = await validateAuthorName(req, res, authorSubschema);

        if (wasApproved !== true) return;

        const validatedAuthorExistence = await foundAuthorInBooks(req, res);

        if (validatedAuthorExistence === true) next();
    });

    app.get(ValidUrlAddresses.GetAuthor, async (req, res) => {
        const author = req.params.author;

        const allBooks = JSON.parse(await getBooks());

        const authorBooks = await allAuthorBooks(allBooks, author);

        res.status(HttpResCodes.Accepted).send(`
            All books of author ${author}: ${JSON.stringify(authorBooks)}    
        `);
    });

    app.use(ValidUrlAddresses.GetPublicationYear, async (req, res, next) => {
        const validatedYear = await validateYear(req, res);

        if (validatedYear !== true) return;

        const validatedYearExistence = await yearExistsValidationMiddleware(req, res);

        if (validatedYearExistence === true) next();
    });

    app.get(ValidUrlAddresses.GetPublicationYear, async (req, res) => {
        const year = Number(req.params.year);

        const allBooks = JSON.parse(await getBooks());

        const allPublishYearBooks = await findAllYearBooks(allBooks, year);

        res.status(HttpResCodes.Accepted).send(`
            All books released in ${year}: ${JSON.stringify(allPublishYearBooks)}.    
        `);
    });

    app.use(ValidUrlAddresses.GetGenre, async (req, res, next) => {
        const validatedGenre = await validateGenre(req, res, tagSubschema);

        if (validatedGenre !== true) return;

        const validatedExistence = await genreExistsValidationMiddleware(req, res);

        if (validatedExistence === true) next();
    });

    app.get(ValidUrlAddresses.GetGenre, async (req, res) => {
        const genre = req.params.genre;

        const allBooks = JSON.parse(await getBooks());

        const allBooksInGenre = await findBooksInGenre(allBooks, genre);

        res.status(HttpResCodes.Accepted).send(`
            All books in the ${genre.toLowerCase()} genre: ${JSON.stringify(allBooksInGenre)}    
        `);
    });

    app.get(ValidUrlAddresses.GetAvailable, async (req, res) => {
        const allBooks = JSON.parse(await getBooks());

        const allAvailableBooks = await findAllAvailable(allBooks);

        const displayData = allAvailableBooks.length === 0 ? "[]" : JSON.stringify(allAvailableBooks);

        res.status(HttpResCodes.Accepted).send(`
            All currently available books: ${displayData}    
        `);
    });

    app.get(ValidUrlAddresses.GetBorrowed, async (req, res) => {
        const allBooks = JSON.parse(await getBooks());

        const allBorrowedBooks = await findAllBorrowed(allBooks);

        const displayData = allBorrowedBooks.length === 0 ? "[]" : JSON.stringify(allBorrowedBooks);

        res.status(HttpResCodes.Accepted).send(`
            All currently borrowed books: ${displayData}
        `);
    });

    app.get(ValidUrlAddresses.GetLost, async (req, res) => {
        const allBooks = JSON.parse(await getBooks());

        const allLostBooks = await findAllLost(allBooks);

        const displayData = allLostBooks.length === 0 ? "[]" : JSON.stringify(allLostBooks);

        res.status(HttpResCodes.Accepted).send(`
            All currently lost books: ${displayData}
        `);
    });

    app.use(ValidUrlAddresses.BooksIsbn, async (req, res, next) => {
        const isbnValidated = await validateIsbn(req, res, isbnSubschema);

        if (isbnValidated !== true) return;

        const validatedExistence = await isbnExistenceValidationMiddleware(req, res);

        if (validatedExistence === true) next();
    });

    app.get(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const isbn = req.params.isbn;

        const allBooks = JSON.parse(await getBooks());

        const sameIsbnBook = await findMatchingBook(allBooks, isbn);

        res.status(HttpResCodes.Accepted).send(`Requested book: ${JSON.stringify(sameIsbnBook)}`);
    });

    app.delete(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const isbn = await req.params.isbn;

        const allBooks = JSON.parse(await getBooks());

        if (!(await bookIsbnExist(allBooks, isbn)))
            return res.status(HttpResCodes.NotFound).send("404! Couldn't delete requested book since it doesn't exist");

        const allBooksAfterDeletion = allBooks.filter((book) => book.isbn !== isbn);

        await saveBooks(res, JSON.stringify(allBooksAfterDeletion));

        res.status(HttpResCodes.Accepted).send(
            `Book was deleted successfully! Updated array: ${JSON.stringify(allBooksAfterDeletion)}`
        );
    });

    app.post(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const bookIsbn = req.params.isbn;

        const reassignedBook = req.body;

        if (reassignedBook.isbn !== bookIsbn)
            return res.status(HttpResCodes.BadRequest).send("400! ISBN in URL doesn't match ISBN in book");

        const allBooks = JSON.parse(await getBooks());

        const originalBook = await findMatchingBook(allBooks, bookIsbn);

        const updatedBooksArray = await updateAllBooks(allBooks, reassignedBook, bookIsbn);

        await saveBooks(res, JSON.stringify(updatedBooksArray));

        res.status(HttpResCodes.Accepted).send(`
            Original book: ${JSON.stringify(originalBook)},
            New book: ${JSON.stringify(reassignedBook)}    
        `);
    });

    app.use(ValidUrlAddresses.PutRate, async (req, res, next) => {
        const approvedRating = await ratingValidationMiddleware(req, res, ratingSubschema);

        if (approvedRating === true) next();
    });

    app.all(ValidUrlAddresses.PutAddRate, async (req, res, next) => {
        const wasApproved = await newRatingValidationMiddleware(req, res);

        if (wasApproved === true) next();
    });

    app.put(ValidUrlAddresses.PutAddRate, async (req, res) => {
        const rating = req.body;

        const isbn = req.params.isbn;

        const allBooks = JSON.parse(await getBooks());

        const book = await findMatchingBook(allBooks, isbn);

        book.ratings.push(rating);

        const updatedBooksArray = await updateAllBooks(allBooks, book, isbn);

        await saveBooks(res, JSON.stringify(updatedBooksArray));

        res.status(HttpResCodes.Accepted).send(`
            New rating was added to book ISBN ${isbn}: ${rating}
        `);
    });

    app.all(ValidUrlAddresses.PutUpdateRate, async (req, res, next) => {
        const approvedUpdate = await updateRatingValidationMiddleware(req, res);

        if (approvedUpdate === true) next();
    });

    app.put(ValidUrlAddresses.PutUpdateRate, async (req, res) => {
        const rating = req.body;

        const isbn = req.params.isbn;

        const allBooks = JSON.parse(await getBooks());

        const book = await findMatchingBook(allBooks, isbn);

        const originalBookRatings = book.ratings;

        const updatedRatingsArr = await updateUserRating(originalBookRatings, rating);

        book.ratings = updatedRatingsArr;

        const updatedBooksArray = await updateAllBooks(allBooks, book, isbn);

        await saveBooks(res, JSON.stringify(updatedBooksArray));

        res.status(HttpResCodes.Accepted).send(`
            Updated user ${rating.user} review of book ISBN ${isbn}.
            New rating: ${JSON.stringify(rating)}
        `);
    });

    app.all(ValidUrlAddresses.General, (req, res) => {
        return res.status(HttpResCodes.NotFound).send("404! Page not found");
    });

    app.use(async (err, req, res, next) => {
        console.error(err.stack);

        return res
            .status(HttpResCodes.InternalServerError)
            .send("Internal server error, couldn't continue processing information");
    });
};

export const main = async () => {
    const app = express();

    await handleApp(app);

    getConfig();

    const port = env.get(EnvironmentVariableNames.PORT).asInt();

    app.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
    });
};

main();

export {
    getConfig,
    getBooks,
    saveBooks,
    validateBooksArray,
    bookValidationMiddleware,
    bookExistenceValidationMiddleware,
    validateAuthorName,
    foundAuthorInBooks,
    validateYear,
    yearExistsValidationMiddleware,
    validateGenre,
    genreExistsValidationMiddleware,
    validateIsbn,
    isbnExistenceValidationMiddleware,
    ratingValidationMiddleware,
    newRatingValidationMiddleware,
    updateRatingValidationMiddleware,
    authorNameExists,
    allAuthorBooks,
    publishedInYearExists,
    findAllYearBooks,
    findBooksInGenre,
    findAllAvailable,
    bookIsbnExist,
    findMatchingBook,
    updateAllBooks,
    foundUserRating,
    updateUserRating,
    findMatchingWord,
    wordExistsInSummary,
    allGenresInSummary,
    validateGenresInSummary,
    handleApp,
};
