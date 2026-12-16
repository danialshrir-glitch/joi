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
    InternalServerError: 500,
});

const getConfig = () => {
    const environmentVariables = dotenv.config();

    return environmentVariables.parsed;
};

const validationMiddleware = async (req, res, schema, next) => {
    const reqBody = await req.body;

    if (reqBody === undefined) return res.status(HttpResCodes.BadRequest).send("400! No object was sent.");

    const book = reqBody.book;

    if (book === undefined) return res.status(HttpResCodes.BadRequest).send("400! No book was sent.");

    try {
        await schema.validateAsync(book);
    } catch (err) {
        return res.status(HttpResCodes.BadRequest).send("400! Some details on book are missing or invalid.");
    }

    next();
};

const getBooks = async () => {
    try {
        const books = String(await fs.readFile(BOOKS_FILENAME_PATH, ENCODING_DATA_TYPE));

        return books;
    } catch (err) {
        return [];
    }
};

const saveBooks = async (res, books) => {
    try {
        await fs.writeFile(BOOKS_FILENAME_PATH, books);
    } catch (err) {
        return res.status(HttpResCodes.InternalServerError).send("500! Couldn't save books data in file");
    }
};

const checkUniquenessId = (book, books) => {
    return books.find((curBook) => curBook.isbn === book.isbn) === undefined;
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
            .required(),
    });

    app.get(ValidUrlAddresses.Books, async (req, res) => {
        const books = await getBooks();

        res.status(HttpResCodes.Accepted).send(`List of all books: ${books}`);
    });

    app.all(ValidUrlAddresses.Books, async (req, res, next) => {
        await validationMiddleware(req, res, booksSchema, next);
    });

    app.post(ValidUrlAddresses.Books, async (req, res) => {
        const book = await req.body;

        const booksFileData = await getBooks();

        const allBooks = booksFileData.length === 0 ? booksFileData : JSON.parse(booksFileData);

        if (!checkUniquenessId(book, allBooks))
            return res.status(HttpResCodes.BadRequest).send("400! Couldn't save book because its ISBN already appears in the list");

        allBooks.push(book);

        await saveBooks(res, JSON.stringify(allBooks));

        res.status(HttpResCodes.Accepted).send(`List of all current books: ${JSON.stringify(allBooks)}`);

        return;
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

export { getConfig, validationMiddleware, getBooks, checkUniquenessId, handleApp };
