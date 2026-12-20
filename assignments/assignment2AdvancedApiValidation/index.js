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
const MIN_SCORE = 1;
const MAX_SCORE = 5;
const MAX_RATINGS_PER_USER = 1;
const BOOKS_FILENAME_PATH = "./books.json";
const ENCODING_DATA_TYPE = "UTF-8";
const ValidStautses = Object.freeze({
    Available: "available",
    Ratings: "borrowed",
    Lost: "lost",
});
const EnvironmentVariableNames = Object.freeze({
    PORT: "PORT",
});
const ValidUrlAddresses = Object.freeze({
    Books: "/books",
    BooksIsbn: "/books/:isbn",
    GetAvailable: "/books/available",
    PutRate: "/books/:isbn/rate",
    General: "/{*splat}",
});
const HttpResCodes = Object.freeze({
    Accepted: 202,
    BadRequest: 400,
    NotFound: 404,
    InternalServerError: 500,
});

const getConfig = () => {
    const environmentVariables = dotenv.config();

    return environmentVariables.parsed;
};

const validationMiddleware = async (req, res, schema, next) => {
    const reqBody = await req.body;

    if (reqBody === undefined) return res.status(HttpResCodes.BadRequest).send("400! No book was sent.");

    try {
        await schema.validateAsync(reqBody);
    } catch (err) {
        console.log(err);
        return res.status(HttpResCodes.BadRequest).send("400! Some details on book are missing or invalid.");
    }

    next();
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
};

const bookIsbnExist = async (books, isbn) => {
    return (await books.find((book) => book.isbn === isbn)) !== undefined;
};

const bookNotExist = async (books, book) => {
    return (await books.find((curBook) => curBook.isbn === book.isbn)) === undefined;
};

const findMatchingBook = async (books, isbn) => {
    return await books.find((book) => book.isbn === isbn);
};

const findAllAvailable = async (books) => {
    return await books.map((book) => {
        if (book.status === ValidStautses.Available)
            return book;
    });
};

const handleApp = async (app) => {
    app.use(compression());
    app.use(express.json());

    const booksSchema = Joi.object({
        title: Joi.string()
            .pattern(/^[A-Za-z\s\-\.]+$/)
            .min(MIN_TITLE_LEN)
            .max(MAX_TITLE_LEN)
            .required(),
        author: Joi.string()
            .pattern(/^[A-Za-z\s\-\.]+$/)
            .min(MIN_AUTHOR_LEN)
            .max(MAX_AUTHOR_LEN)
            .required(),
        isbn: Joi.string().alphanum().length(EXACT_ISBN_LEN).required(),
        publicationDate: Joi.date().required(),
        isAvailable: Joi.boolean().required(),
        tags: Joi.array()
            .items(
                Joi.string()
                    .pattern(/^[A-Za-z\s\-]+$/)
                    .min(MIN_TAG_LEN)
                    .max(MAX_TAG_LEN)
                    .required()
            )
            .min(MIN_TAGS_NUMBER)
            .unique()
            .required(),
        status: Joi.string()
            .valid(...Object.values(ValidStautses))
            .required(),
        ratings: Joi.array()
            .items(
                Joi.object({
                    user: Joi.string().email().required(),
                    score: Joi.number().min(MIN_SCORE).max(MAX_SCORE).required(),
                }).required()
            )
            .max(MAX_RATINGS_PER_USER)
            .required(),
        borrowedBy: Joi.string().email().when("isAvailable", {
            is: false,
            then: Joi.required(),
        }),
    });

    app.get(ValidUrlAddresses.Books, async (req, res) => {
        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        const booksData = allBooks.length === 0 ? "[]" : JSON.stringify(allBooks);

        res.status(HttpResCodes.Accepted).send(`List of all books: ${booksData}`);
    });

    app.get(ValidUrlAddresses.GetAvailable, async (req, res) => {
        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        if (allBooks.length === 0)
            return res
                .status(HttpResCodes.NotFound)
                .send("404! No books were created and so no book is currently available");

        const allAvailableBooks = await findAllAvailable(allBooks);

        res.status(HttpResCodes.Accepted).send(`
            All currently available books: ${JSON.stringify(allAvailableBooks)}    
        `);
    });

    app.get(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const isbn = await req.params.isbn;

        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        if (allBooks.length === 0)
            return res
                .status(HttpResCodes.BadRequest)
                .send("400! No books currently exist and so no book with same ISBN code is available");

        const sameIsbnBook = await findMatchingBook(allBooks, isbn);

        if (sameIsbnBook === undefined)
            return res.status(HttpResCodes.BadRequest).send("Couldn't find a book with matching ISBN");

        res.status(HttpResCodes.Accepted).send(`Requested book: ${JSON.stringify(sameIsbnBook)}`);
    });

    app.delete(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const isbn = req.params.isbn;

        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        if (!(await bookIsbnExist(allBooks, isbn)))
            return res.status(HttpResCodes.NotFound).send("404! Couldn't delete requested book since it doesn't exist");

        const allBooksAfterDeletion = allBooks.filter((book) => book.isbn !== isbn);

        await saveBooks(res, JSON.stringify(allBooksAfterDeletion));

        res.status(HttpResCodes.Accepted).send(
            `Book was deleted successfully! Updated array: ${JSON.stringify(allBooksAfterDeletion)}`
        );
    });

    app.use(ValidUrlAddresses.Books, async (req, res, next) => {
        await validationMiddleware(req, res, booksSchema, next);
    });

    app.post(ValidUrlAddresses.Books, async (req, res) => {
        const book = await req.body;

        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        if (!(await bookNotExist(allBooks, book)))
            return res
                .status(HttpResCodes.BadRequest)
                .send("400! Couldn't save book because its ISBN already appears in the list");

        allBooks.push(book);

        await saveBooks(res, JSON.stringify(allBooks));

        res.status(HttpResCodes.Accepted).send(`List of all current books: ${JSON.stringify(allBooks)}`);

        return;
    });

    app.post(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const bookIsbn = req.params.isbn;

        const reassignedBook = await req.body;

        if (reassignedBook.isbn !== bookIsbn)
            return res.status(HttpResCodes.BadRequest).send("400! ISBN in URL doesn't match ISBN in book");

        const originalBooksArray = await getBooks();

        const allBooks = originalBooksArray === undefined ? [] : JSON.parse(originalBooksArray);

        const originalBook = await findMatchingBook(allBooks, bookIsbn);

        if (originalBook === undefined)
            return res.status(HttpResCodes.NotFound).send("404! Couldn't find a book with matching ISBN");

        const updatedBooksArray = allBooks.map((curBook) => {
            if (curBook.isbn === bookIsbn) return reassignedBook;

            return curBook;
        });

        await saveBooks(res, JSON.stringify(updatedBooksArray));

        res.status(HttpResCodes.Accepted).send(`
            Original book: ${JSON.stringify(originalBook)},
            New book: ${JSON.stringify(reassignedBook)}    
        `);
    });

    app.all(ValidUrlAddresses.General, async (req, res) => {
        res.status(HttpResCodes.NotFound).send("404! Page not found");

        return;
    });

    app.use((err, req, res, next) => {
        console.error(err.stack);

        res.status(HttpResCodes.InternalServerError).send(
            "Internal server error, couldn't continue processing information"
        );

        return;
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

export { getConfig, validationMiddleware, getBooks, bookNotExist as checkUniquenessId, handleApp };
