import Joi from "joi";
import express from "express";
import dotenv from "dotenv";
import env from "env-var";

const MIN_TITLE_LEN = 3;
const MAX_TITLE_LEN = 100;
const MIN_AUTHOR_LEN = 3;
const MAX_AUTHOR_LEN = 50;
const EXACT_ISBN_LEN = 13;
const MIN_TAG_LEN = 3;
const MAX_TAG_LEN = 30;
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

const handleApp = async (app) => {
    app.all(ValidUrlAddresses.General, async (req, res) => {
        res.status(HttpResCodes.NotFound).send("404! Page not found");
    });

    app.use((err, req, res, next) => {
        console.error(err.stack);

        res.status(HttpResCodes.InternalServerError).send(
            "Internal server error, couldn't continue processing information"
        );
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

export { getConfig, handleApp };
