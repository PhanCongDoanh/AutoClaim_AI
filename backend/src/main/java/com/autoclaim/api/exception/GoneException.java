package com.autoclaim.api.exception;

/** 410 Gone: the resource existed but was deleted on purpose (e.g. an ID card photo past its retention period). */
public class GoneException extends RuntimeException {

    public GoneException(String message) {
        super(message);
    }
}
