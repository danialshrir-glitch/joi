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
const MIN_TAG_LEN = 3;
const MAX_TAG_LEN = 30;
const BOOKS_FILENAME_PATH = "./books.json";
const ENCODING_DATA_TYPE = "UTF-8";
const EnvironmentVariableNames = Object.freeze({
    PORT: "PORT",
});
const ValidUrlAddresses = Object.freeze({
    Books: "/books",
    BooksIsbn: "/books/:isbn",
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
};

const validateBooksArray = async (res) => {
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

    const allBooks = JSON.parse(await getBooks());

    if (await bookIsbnExist(allBooks, bookIsbn))
        return res
            .status(HttpResCodes.Conflict)
            .send("409! Book with same ISBN already exists. Insert a different book");

    return true;
};

const validateIsbn = async (req, res, schema) => {
    const isbn = req.params.isbn;

    if (!isbn || isbn === undefined) return res.status(HttpResCodes.BadRequest).send("400! No ISBN was given");

    try {
        await schema.validateAsync(isbn);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send("400! Given ISBN is invalid, try another one");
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

const findMatchingBook = async (books, isbn) => {
    return await books.find((book) => book.isbn === isbn);
};

const bookIsbnExist = async (books, isbn) => {
    return (await findMatchingBook(books, isbn)) !== undefined;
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
        .required();

    const tagsSubschema = Joi.array().items(tagSubschema).required();

    const booksSchema = Joi.object({
        title: titleSubschema,
        author: authorSubschema,
        isbn: isbnSubschema,
        publicationDate: publicationDateSubschema,
        isAvailable: isAvailableSubschema,
        tags: tagsSubschema,
    });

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
        const book = await req.body;

        const allBooks = JSON.parse(await getBooks());

        allBooks.push(book);

        await saveBooks(res, JSON.stringify(allBooks));

        res.status(HttpResCodes.Accepted).send(`List of all current books: ${JSON.stringify(allBooks)}`);
    });

    app.use(ValidUrlAddresses.Books, async (req, res, next) => {
        const booksCreated = await validateBooksArray(res);

        if (booksCreated === true) next();
    });

    app.use(ValidUrlAddresses.BooksIsbn, async (req, res, next) => {
        const isbnValidated = await validateIsbn(req, res, isbnSubschema);

        if (isbnValidated !== true) return;

        const validatedExistence = await isbnExistenceValidationMiddleware(req, res);

        if (validatedExistence === true) next();
    });

    app.get(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const isbn = await req.params.isbn;

        const allBooks = JSON.parse(await getBooks());

        const sameIsbnBook = await findMatchingBook(allBooks, isbn);

        res.status(HttpResCodes.Accepted).send(`Requested book: ${JSON.stringify(sameIsbnBook)}`);
    });

    app.delete(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const isbn = req.params.isbn;

        const allBooks = JSON.parse(await getBooks());

        const allBooksAfterDeletion = allBooks.filter((book) => book.isbn !== isbn);

        await saveBooks(res, JSON.stringify(allBooksAfterDeletion));

        res.status(HttpResCodes.Accepted).send(
            `Book was deleted successfully! Updated array: ${JSON.stringify(allBooksAfterDeletion)}`
        );
    });

    app.post(ValidUrlAddresses.BooksIsbn, async (req, res) => {
        const bookIsbn = req.params.isbn;

        const reassignedBook = await req.body;

        if (reassignedBook.isbn !== bookIsbn)
            return res.status(HttpResCodes.BadRequest).send("400! ISBN in URL doesn't match ISBN in book");

        const allBooks = JSON.parse(await getBooks());

        const originalBook = await findMatchingBook(allBooks, bookIsbn);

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

export { getConfig, bookValidationMiddleware, getBooks, handleApp };
